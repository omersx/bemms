'use client';

/**
 * BEMMS AI — Copilot Provider
 *
 * React context managing copilot state with SSE streaming support.
 * Connects to the /api/ai/copilot/stream endpoint and progressively
 * renders agent steps (thinking, tool calls, text deltas) in real-time.
 */

import {
  createContext,
  useContext,
  useState,
  useCallback,
  useRef,
  useEffect,
  type ReactNode,
} from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  getCopilotSessions,
  getCopilotSessionMessages,
  archiveCopilotSession,
  hasConfiguredCopilotProvider,
} from '@/lib/actions/ai-knowledge';
import type { CopilotPageContext, CopilotSource, AgentStep } from '@/lib/ai/orchestrator/types';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface CopilotChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: CopilotSource[];
  limitations?: string[];
  modelId?: string;
  latencyMs?: number;
  /** Agent steps for this message (only for assistant messages during/after streaming) */
  steps?: AgentStep[];
  createdAt: Date;
}

export interface CopilotSession {
  id: string;
  title: string | null;
  contextType: string | null;
  contextId: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

interface CopilotContextValue {
  /** Whether the copilot panel is open */
  isOpen: boolean;
  /** Toggle the copilot panel */
  togglePanel: () => void;
  /** Open the panel */
  openPanel: () => void;
  /** Close the panel */
  closePanel: () => void;

  /** Current page context (device, ticket, etc.) */
  pageContext: CopilotPageContext | undefined;
  /** Set the page context */
  setPageContext: (ctx: CopilotPageContext | undefined) => void;

  /** Current session ID */
  sessionId: string | undefined;
  /** Messages in the current session */
  messages: CopilotChatMessage[];
  /** Whether a message is being processed */
  isLoading: boolean;
  /** Active steps for the message currently being streamed */
  activeSteps: AgentStep[];

  /** Send a message to the copilot (streams response) */
  sendMessage: (text: string) => Promise<void>;
  /** Stop the currently streaming response */
  stopStreaming: () => void;
  /** Start a new session */
  newSession: () => void;
  /** Load a previous session */
  loadSession: (sessionId: string) => Promise<void>;
  /** Archive the current session */
  archiveSession: () => Promise<void>;
  /** Archive any session by ID */
  archiveSessionById: (id: string) => Promise<void>;

  /** List of previous sessions */
  sessions: CopilotSession[];
  /** Refresh sessions list */
  refreshSessions: () => Promise<void>;

  /** Whether an AI model provider is configured */
  modelConfigured: boolean;
  /** Whether the user can configure Copilot providers (/admin/copilot) */
  canConfigure: boolean;
}

const CopilotContext = createContext<CopilotContextValue | null>(null);

// ── Hook ──────────────────────────────────────────────────────────────────────

export function useCopilot() {
  const ctx = useContext(CopilotContext);
  if (!ctx) {
    throw new Error('useCopilot must be used within a CopilotProvider');
  }
  return ctx;
}

// ── Provider ──────────────────────────────────────────────────────────────────

interface CopilotProviderProps {
  children: ReactNode;
  /** Initial page context (set automatically by the page) */
  initialContext?: CopilotPageContext;
  /** Initial server-checked provider availability */
  initialModelConfigured?: boolean;
  /** Whether the user can configure Copilot providers */
  canConfigure?: boolean;
}

export function CopilotProvider({
  children,
  initialContext,
  initialModelConfigured = true,
  canConfigure = false,
}: CopilotProviderProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [pageContext, setPageContext] = useState<CopilotPageContext | undefined>(initialContext);
  const [modelConfigured, setModelConfigured] = useState(initialModelConfigured);
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [messages, setMessages] = useState<CopilotChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [activeSteps, setActiveSteps] = useState<AgentStep[]>([]);
  const [sessions, setSessions] = useState<CopilotSession[]>([]);
  const locale = useLocale();
  const t = useTranslations('copilot');
  const messageIdCounter = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Update context when initialContext changes (page navigation)
  useEffect(() => {
    setPageContext(initialContext);
  }, [initialContext]);

  useEffect(() => {
    setModelConfigured(initialModelConfigured);
  }, [initialModelConfigured]);

  // Refresh provider configuration status when drawer opens so recent /admin/copilot changes reflect immediately
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    hasConfiguredCopilotProvider()
      .then((configured) => {
        if (active) setModelConfigured(configured);
      })
      .catch(() => {
        // Keep current status on transient error
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  const generateId = useCallback(() => {
    messageIdCounter.current += 1;
    return `msg-${Date.now()}-${messageIdCounter.current}`;
  }, []);

  const togglePanel = useCallback(() => setIsOpen((prev) => !prev), []);
  const openPanel = useCallback(() => setIsOpen(true), []);
  const closePanel = useCallback(() => setIsOpen(false), []);

  const refreshSessions = useCallback(async () => {
    try {
      const result = await getCopilotSessions();
      if (result.success && result.data) {
        setSessions(result.data as CopilotSession[]);
      }
    } catch {
      // Silently fail
    }
  }, []);

  const stopStreaming = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsLoading(false);
    setActiveSteps([]);
  }, []);

  // ── Streaming message handler ─────────────────────────────────────────────

  const sendMessageHandler = useCallback(
    async (text: string) => {
      if (!text.trim() || isLoading) return;

      // Abort any in-progress stream
      abortControllerRef.current?.abort();
      const abortController = new AbortController();
      abortControllerRef.current = abortController;

      // Optimistically add user message
      const userMsg: CopilotChatMessage = {
        id: generateId(),
        role: 'user',
        content: text.trim(),
        createdAt: new Date(),
      };

      const assistantMsgId = generateId();
      setMessages((prev) => [...prev, userMsg]);
      setIsLoading(true);
      setActiveSteps([]);

      // Accumulated state for the assistant message
      let streamedContent = '';
      let streamedSources: CopilotSource[] = [];
      let streamedLimitations: string[] = [];
      let streamedModelId: string | undefined;
      let streamedLatencyMs: number | undefined;
      let resolvedSessionId: string | undefined = sessionId;
      const collectedSteps: AgentStep[] = [];
      let stepsSnapshot: AgentStep[] = [];

      try {
        const response = await fetch('/api/ai/copilot/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text.trim(),
            sessionId,
            locale: locale === 'ar' ? 'ar' : 'en',
            context: pageContext
              ? { type: pageContext.type, id: pageContext.id, label: pageContext.label }
              : undefined,
          }),
          signal: abortController.signal,
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({ error: 'Request failed' }));
          throw new Error(errorData.error || `HTTP ${response.status}`);
        }

        // Parse SSE stream
        const reader = response.body?.getReader();
        if (!reader) throw new Error('No response body');

        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });

          // Process complete SSE lines
          const lines = buffer.split('\n');
          buffer = lines.pop() || ''; // Keep incomplete line in buffer

          for (const line of lines) {
            if (!line.startsWith('data: ')) continue;

            try {
              const step: AgentStep = JSON.parse(line.slice(6));

              // Avoid storing thousands of text_delta chunks in collectedSteps (prevents O(N^2) cloning/memory churn)
              if (step.type !== 'text_delta') {
                collectedSteps.push(step);
                stepsSnapshot = [...collectedSteps];
                setActiveSteps(stepsSnapshot);
              }

              // Process step-specific state
              switch (step.type) {
                case 'session_resolved':
                  resolvedSessionId = step.sessionId;
                  setSessionId(step.sessionId);
                  break;

                case 'text_delta':
                  streamedContent += step.content;
                  // Update the assistant message content progressively
                  setMessages((prev) => {
                    const existing = prev.find((m) => m.id === assistantMsgId);
                    if (existing) {
                      return prev.map((m) =>
                        m.id === assistantMsgId
                          ? { ...m, content: streamedContent, steps: stepsSnapshot }
                          : m
                      );
                    }
                    // First text_delta — add the assistant message
                    return [
                      ...prev,
                      {
                        id: assistantMsgId,
                        role: 'assistant' as const,
                        content: streamedContent,
                        steps: stepsSnapshot,
                        createdAt: new Date(),
                      },
                    ];
                  });
                  break;

                case 'sources':
                  streamedSources = step.sources;
                  break;

                case 'limitations':
                  streamedLimitations = step.items;
                  break;

                case 'done':
                  streamedLatencyMs = step.latencyMs;
                  streamedModelId = step.modelId;
                  if (step.modelId) {
                    setModelConfigured(true);
                  }
                  break;

                case 'error':
                  // Show error in the step feed — don't replace content
                  break;
              }
            } catch {
              // Skip malformed SSE lines
            }
          }
        }

        // Finalize the assistant message with all collected data
        setMessages((prev) => {
          const existing = prev.find((m) => m.id === assistantMsgId);
          const finalMsg: CopilotChatMessage = {
            id: assistantMsgId,
            role: 'assistant',
            content: streamedContent || t('message.noResponse'),
            sources: streamedSources,
            limitations: streamedLimitations,
            modelId: streamedModelId,
            latencyMs: streamedLatencyMs,
            steps: [...collectedSteps],
            createdAt: new Date(),
          };

          if (existing) {
            return prev.map((m) => (m.id === assistantMsgId ? finalMsg : m));
          }
          return [...prev, finalMsg];
        });
      } catch (error: any) {
        if (error.name === 'AbortError') return; // Intentional abort

        // Add error message
        setMessages((prev) => {
          const existing = prev.find((m) => m.id === assistantMsgId);
          const errorMsg: CopilotChatMessage = {
            id: assistantMsgId,
            role: 'assistant',
            content: error.message || t('message.connectionError'),
            steps: collectedSteps.length > 0
              ? [...collectedSteps, { type: 'error' as const, message: error.message }]
              : [{ type: 'error' as const, message: error.message }],
            createdAt: new Date(),
          };

          if (existing) {
            return prev.map((m) => (m.id === assistantMsgId ? errorMsg : m));
          }
          return [...prev, errorMsg];
        });
      } finally {
        setIsLoading(false);
        setActiveSteps([]);
        if (abortControllerRef.current === abortController) {
          abortControllerRef.current = null;
        }
        if (resolvedSessionId) {
          refreshSessions();
        }
      }
    },
    [isLoading, sessionId, locale, pageContext, generateId, refreshSessions, t]
  );

  const newSession = useCallback(() => {
    abortControllerRef.current?.abort();
    setSessionId(undefined);
    setMessages([]);
    setActiveSteps([]);
  }, []);

  const loadSession = useCallback(
    async (id: string) => {
      setIsLoading(true);
      try {
        const result = await getCopilotSessionMessages(id);
        if (result.success && result.data) {
          setSessionId(id);
          setMessages(
            (result.data.messages || []).map((m: any) => ({
              id: m.id,
              role: m.role as 'user' | 'assistant',
              content: m.content,
              modelId: m.modelId,
              createdAt: new Date(m.createdAt),
            }))
          );
        }
      } catch {
        // Silently fail — user can retry
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const archiveSessionById = useCallback(
    async (id: string) => {
      try {
        await archiveCopilotSession(id);
        if (id === sessionId) {
          newSession();
        }
        await refreshSessions();
      } catch {
        // Silently fail
      }
    },
    [sessionId, newSession, refreshSessions]
  );

  const archiveSessionHandler = useCallback(async () => {
    if (!sessionId) return;
    await archiveSessionById(sessionId);
  }, [sessionId, archiveSessionById]);

  const value: CopilotContextValue = {
    isOpen,
    togglePanel,
    openPanel,
    closePanel,
    pageContext,
    setPageContext,
    sessionId,
    messages,
    isLoading,
    activeSteps,
    sendMessage: sendMessageHandler,
    stopStreaming,
    newSession,
    loadSession,
    archiveSession: archiveSessionHandler,
    archiveSessionById,
    sessions,
    refreshSessions,
    modelConfigured,
    canConfigure,
  };

  return (
    <CopilotContext.Provider value={value}>
      {children}
    </CopilotContext.Provider>
  );
}
