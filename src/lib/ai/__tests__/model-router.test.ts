/**
 * BEMMS AI — Model Router Tests
 *
 * Tests for the model routing subsystem:
 * - Request classifier (complexity, vision, reasoning, privacy)
 * - Slot preference ordering
 * - Router creation and model selection
 * - Fallback behavior
 * - Environment configuration loading
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// ── Classifier tests ──────────────────────────────────────────────────────────

describe('Request Classifier', () => {
  let classifyRequest: typeof import('../routing/classifier').classifyRequest;
  let classifyComplexity: typeof import('../routing/classifier').classifyComplexity;
  let detectVisionNeed: typeof import('../routing/classifier').detectVisionNeed;
  let detectReasoningNeed: typeof import('../routing/classifier').detectReasoningNeed;
  let classifyPrivacy: typeof import('../routing/classifier').classifyPrivacy;
  let detectImageReferences: typeof import('../routing/classifier').detectImageReferences;

  beforeEach(async () => {
    const mod = await import('../routing/classifier');
    classifyRequest = mod.classifyRequest;
    classifyComplexity = mod.classifyComplexity;
    detectVisionNeed = mod.detectVisionNeed;
    detectReasoningNeed = mod.detectReasoningNeed;
    classifyPrivacy = mod.classifyPrivacy;
    detectImageReferences = mod.detectImageReferences;
  });

  describe('classifyComplexity', () => {
    it('classifies short simple questions as simple', () => {
      expect(classifyComplexity('what is the status')).toBe('simple');
      expect(classifyComplexity('list devices')).toBe('simple');
      expect(classifyComplexity('hello')).toBe('simple');
      expect(classifyComplexity('how many pumps?')).toBe('simple');
    });

    it('classifies reasoning keywords as complex', () => {
      expect(classifyComplexity('analyze the failure patterns and compare with previous trends')).toBe('complex');
      expect(classifyComplexity('investigate root cause and recommend corrective actions')).toBe('complex');
    });

    it('classifies reasoning skill ID as complex', () => {
      expect(classifyComplexity('tell me about pump 42', undefined, 'failure-analysis')).toBe('complex');
      expect(classifyComplexity('equipment info', undefined, 'equipment-analysis')).toBe('complex');
    });

    it('classifies app-help skill as simple', () => {
      expect(classifyComplexity('how do I add a device?', undefined, 'app-help')).toBe('simple');
    });

    it('classifies device context with reasoning as complex', () => {
      expect(classifyComplexity(
        'what are the risk factors for this equipment?',
        { type: 'device', id: '123' },
      )).toBe('complex');
    });

    it('classifies device context without reasoning as moderate', () => {
      expect(classifyComplexity(
        'show me the maintenance history',
        { type: 'device', id: '123' },
      )).toBe('moderate');
    });

    it('classifies medium-length generic questions as moderate', () => {
      expect(classifyComplexity(
        'can you help me understand the ventilator maintenance schedule and what needs to be done next month',
      )).toBe('moderate');
    });
  });

  describe('detectVisionNeed', () => {
    it('detects image attachments', () => {
      expect(detectVisionNeed('look at this', true)).toBe(true);
    });

    it('detects vision keywords in message', () => {
      expect(detectVisionNeed('please inspect the photo of the pump', false)).toBe(true);
      expect(detectVisionNeed('can you see the damage on this image', false)).toBe(true);
      expect(detectVisionNeed('scan the qr code on the label', false)).toBe(true);
    });

    it('returns false for non-vision messages', () => {
      expect(detectVisionNeed('list all overdue maintenance tasks', false)).toBe(false);
    });
  });

  describe('detectReasoningNeed', () => {
    it('detects multiple reasoning keywords', () => {
      expect(detectReasoningNeed('analyze failure patterns and predict future issues')).toBe(true);
    });

    it('detects reasoning skill', () => {
      expect(detectReasoningNeed('something', 'failure-analysis')).toBe(true);
      expect(detectReasoningNeed('something', 'biomedical-reporting')).toBe(true);
    });

    it('returns false for simple messages', () => {
      expect(detectReasoningNeed('list devices')).toBe(false);
      expect(detectReasoningNeed('show schedule', 'app-help')).toBe(false);
    });
  });

  describe('classifyPrivacy', () => {
    it('detects sensitive content', () => {
      expect(classifyPrivacy('patient medical records')).toBe('sensitive');
      expect(classifyPrivacy('contains hipaa protected information')).toBe('sensitive');
      expect(classifyPrivacy('personal health data diagnosis')).toBe('sensitive');
    });

    it('returns standard for normal messages', () => {
      expect(classifyPrivacy('list maintenance tasks')).toBe('standard');
      expect(classifyPrivacy('pump failure history')).toBe('standard');
    });
  });

  describe('detectImageReferences', () => {
    it('detects base64 image data', () => {
      expect(detectImageReferences('here is data:image/png;base64,abc123')).toBe(true);
    });

    it('detects image file extensions', () => {
      expect(detectImageReferences('see file photo.jpg for damage')).toBe(true);
      expect(detectImageReferences('uploaded pump-front.png')).toBe(true);
    });

    it('returns false for no image references', () => {
      expect(detectImageReferences('maintenance report for pump 42')).toBe(false);
    });
  });

  describe('classifyRequest (integration)', () => {
    it('classifies a simple question', () => {
      const result = classifyRequest('what is the status of pump 42?');
      expect(result.complexity).toBe('simple');
      expect(result.requiresVision).toBe(false);
      expect(result.requiresReasoning).toBe(false);
      expect(result.privacyLevel).toBe('standard');
      expect(result.hasImages).toBe(false);
    });

    it('classifies a complex analysis request', () => {
      const result = classifyRequest(
        'analyze the failure patterns for all ventilators and compare with the trends from the previous quarter to predict future issues',
        { type: 'device', id: '123' },
        'failure-analysis',
      );
      expect(result.complexity).toBe('complex');
      expect(result.requiresReasoning).toBe(true);
      expect(result.privacyLevel).toBe('standard');
    });

    it('classifies a vision request with image attachment', () => {
      const result = classifyRequest('what damage do you see?', undefined, undefined, true);
      expect(result.requiresVision).toBe(true);
      expect(result.hasImages).toBe(true);
    });

    it('classifies sensitive data request', () => {
      const result = classifyRequest('show patient diagnosis records for equipment exposure');
      expect(result.privacyLevel).toBe('sensitive');
    });
  });
});

// ── Slot preference tests ─────────────────────────────────────────────────────

describe('Slot Preferences', () => {
  let getPreferredSlots: typeof import('../routing/router').getPreferredSlots;

  beforeEach(async () => {
    const mod = await import('../routing/router');
    getPreferredSlots = mod.getPreferredSlots;
  });

  it('prefers fast slot for simple questions', () => {
    const slots = getPreferredSlots({
      complexity: 'simple',
      requiresVision: false,
      requiresReasoning: false,
      privacyLevel: 'standard',
      hasImages: false,
    });
    expect(slots[0]).toBe('fast');
  });

  it('prefers reasoning slot for complex analysis', () => {
    const slots = getPreferredSlots({
      complexity: 'complex',
      requiresVision: false,
      requiresReasoning: true,
      privacyLevel: 'standard',
      hasImages: false,
    });
    expect(slots[0]).toBe('reasoning');
  });

  it('prefers vision slot for image requests', () => {
    const slots = getPreferredSlots({
      complexity: 'simple',
      requiresVision: true,
      requiresReasoning: false,
      privacyLevel: 'standard',
      hasImages: true,
    });
    expect(slots[0]).toBe('vision');
  });

  it('prefers local slot for sensitive data', () => {
    const slots = getPreferredSlots({
      complexity: 'simple',
      requiresVision: false,
      requiresReasoning: false,
      privacyLevel: 'sensitive',
      hasImages: false,
    });
    expect(slots[0]).toBe('local');
  });

  it('provides fallback slots', () => {
    const slots = getPreferredSlots({
      complexity: 'complex',
      requiresVision: false,
      requiresReasoning: true,
      privacyLevel: 'standard',
      hasImages: false,
    });
    expect(slots.length).toBeGreaterThanOrEqual(2);
    expect(slots).toContain('fast'); // fallback
  });
});

// ── Router tests ──────────────────────────────────────────────────────────────

describe('Model Router', () => {
  let createModelRouter: typeof import('../routing/router').createModelRouter;

  beforeEach(async () => {
    const mod = await import('../routing/router');
    createModelRouter = mod.createModelRouter;
  });

  it('selects the correct slot when configured', () => {
    const router = createModelRouter({
      slots: {
        fast: { providerId: 'openai', modelId: 'gpt-4o-mini', enabled: true },
        reasoning: { providerId: 'anthropic', modelId: 'claude-sonnet-4-20250514', enabled: true },
      },
      defaultProviderId: 'openai',
      defaultModelId: 'gpt-4o',
    });

    const resolved = router.selectModel({
      complexity: 'simple',
      requiresVision: false,
      requiresReasoning: false,
      privacyLevel: 'standard',
      hasImages: false,
    });

    expect(resolved).toBeDefined();
    expect(resolved!.slot).toBe('fast');
    expect(resolved!.providerId).toBe('openai');
    expect(resolved!.modelId).toBe('gpt-4o-mini');
  });

  it('selects reasoning slot for complex requests', () => {
    const router = createModelRouter({
      slots: {
        fast: { providerId: 'openai', modelId: 'gpt-4o-mini', enabled: true },
        reasoning: { providerId: 'anthropic', modelId: 'claude-sonnet-4-20250514', enabled: true },
      },
      defaultProviderId: 'openai',
      defaultModelId: 'gpt-4o',
    });

    const resolved = router.selectModel({
      complexity: 'complex',
      requiresVision: false,
      requiresReasoning: true,
      privacyLevel: 'standard',
      hasImages: false,
    });

    expect(resolved).toBeDefined();
    expect(resolved!.slot).toBe('reasoning');
    expect(resolved!.providerId).toBe('anthropic');
  });

  it('falls back to next slot when preferred is not configured', () => {
    const router = createModelRouter({
      slots: {
        fast: { providerId: 'openai', modelId: 'gpt-4o-mini', enabled: true },
        // no vision slot
      },
      defaultProviderId: 'openai',
      defaultModelId: 'gpt-4o',
    });

    // Vision request but no vision slot → falls to reasoning → falls to fast
    const resolved = router.selectModel({
      complexity: 'simple',
      requiresVision: true,
      requiresReasoning: false,
      privacyLevel: 'standard',
      hasImages: true,
    });

    expect(resolved).toBeDefined();
    expect(resolved!.slot).toBe('fast'); // fell through vision → reasoning → fast
  });

  it('falls back to default provider when no slots configured', () => {
    const router = createModelRouter({
      slots: {},
      defaultProviderId: 'openai',
      defaultModelId: 'gpt-4o',
    });

    const resolved = router.selectModel({
      complexity: 'simple',
      requiresVision: false,
      requiresReasoning: false,
      privacyLevel: 'standard',
      hasImages: false,
    });

    expect(resolved).toBeDefined();
    expect(resolved!.slot).toBe('default');
    expect(resolved!.providerId).toBe('openai');
    expect(resolved!.modelId).toBe('gpt-4o');
  });

  it('returns undefined when nothing is configured', () => {
    const router = createModelRouter({ slots: {} });

    const resolved = router.selectModel({
      complexity: 'simple',
      requiresVision: false,
      requiresReasoning: false,
      privacyLevel: 'standard',
      hasImages: false,
    });

    expect(resolved).toBeUndefined();
  });

  it('skips disabled slots', () => {
    const router = createModelRouter({
      slots: {
        fast: { providerId: 'openai', modelId: 'gpt-4o-mini', enabled: false },
        reasoning: { providerId: 'anthropic', modelId: 'claude-sonnet-4-20250514', enabled: true },
      },
      defaultProviderId: 'openai',
      defaultModelId: 'gpt-4o',
    });

    const resolved = router.selectModel({
      complexity: 'simple',
      requiresVision: false,
      requiresReasoning: false,
      privacyLevel: 'standard',
      hasImages: false,
    });

    // fast is disabled → falls to reasoning
    expect(resolved!.slot).toBe('reasoning');
  });

  it('reports available slots correctly', () => {
    const router = createModelRouter({
      slots: {
        fast: { providerId: 'openai', modelId: 'gpt-4o-mini', enabled: true },
        reasoning: { providerId: 'anthropic', modelId: 'claude-sonnet', enabled: true },
        vision: { providerId: 'google', modelId: 'gemini-pro-vision', enabled: false },
      },
    });

    const slots = router.getAvailableSlots();
    expect(slots).toContain('fast');
    expect(slots).toContain('reasoning');
    expect(slots).not.toContain('vision'); // disabled
    expect(slots).not.toContain('local'); // not configured
  });

  it('returns slot config', () => {
    const router = createModelRouter({
      slots: {
        fast: { providerId: 'openai', modelId: 'gpt-4o-mini', enabled: true },
      },
    });

    const config = router.getSlotConfig('fast');
    expect(config).toBeDefined();
    expect(config!.providerId).toBe('openai');
    expect(config!.modelId).toBe('gpt-4o-mini');

    expect(router.getSlotConfig('vision')).toBeUndefined();
  });
});

// ── Environment config tests ──────────────────────────────────────────────────

describe('Environment Configuration', () => {
  let loadSlotConfigFromEnv: typeof import('../routing/router').loadSlotConfigFromEnv;
  let loadRouterConfigFromEnv: typeof import('../routing/router').loadRouterConfigFromEnv;

  const originalEnv = process.env;

  beforeEach(async () => {
    process.env = { ...originalEnv };
    const mod = await import('../routing/router');
    loadSlotConfigFromEnv = mod.loadSlotConfigFromEnv;
    loadRouterConfigFromEnv = mod.loadRouterConfigFromEnv;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('loads fast slot config from env vars', () => {
    process.env.COPILOT_FAST_PROVIDER = 'openai';
    process.env.COPILOT_FAST_MODEL = 'gpt-4o-mini';
    process.env.COPILOT_FAST_API_KEY = 'sk-fast-key';

    const config = loadSlotConfigFromEnv('fast');
    expect(config).toBeDefined();
    expect(config!.providerId).toBe('openai');
    expect(config!.modelId).toBe('gpt-4o-mini');
    expect(config!.apiKey).toBe('sk-fast-key');
  });

  it('returns undefined when slot env vars are missing', () => {
    const config = loadSlotConfigFromEnv('vision');
    expect(config).toBeUndefined();
  });

  it('requires both provider and model to configure a slot', () => {
    process.env.COPILOT_LOCAL_PROVIDER = 'ollama';
    // No COPILOT_LOCAL_MODEL set

    const config = loadSlotConfigFromEnv('local');
    expect(config).toBeUndefined();
  });

  it('loads full router config from env', () => {
    process.env.COPILOT_PROVIDER = 'openai';
    process.env.COPILOT_MODEL = 'gpt-4o';
    process.env.COPILOT_FAST_PROVIDER = 'openai';
    process.env.COPILOT_FAST_MODEL = 'gpt-4o-mini';
    process.env.COPILOT_REASONING_PROVIDER = 'anthropic';
    process.env.COPILOT_REASONING_MODEL = 'claude-sonnet-4-20250514';

    const config = loadRouterConfigFromEnv();
    expect(config.defaultProviderId).toBe('openai');
    expect(config.defaultModelId).toBe('gpt-4o');
    expect(config.slots.fast).toBeDefined();
    expect(config.slots.fast!.providerId).toBe('openai');
    expect(config.slots.reasoning).toBeDefined();
    expect(config.slots.reasoning!.providerId).toBe('anthropic');
    expect(config.slots.vision).toBeUndefined();
    expect(config.slots.local).toBeUndefined();
  });
});

// ── Multi-provider & resolution integration tests ─────────────────────────────

describe('Provider Routing & Resolution', () => {
  const originalEnv = process.env;

  beforeEach(async () => {
    process.env = { ...originalEnv };
    const { resetModelRouter } = await import('../routing/router');
    const { resetProvidersForTesting } = await import('../providers/registry');
    resetModelRouter();
    resetProvidersForTesting();
  });

  afterEach(async () => {
    process.env = originalEnv;
    const { resetModelRouter } = await import('../routing/router');
    const { resetProvidersForTesting } = await import('../providers/registry');
    resetModelRouter();
    resetProvidersForTesting();
  });

  it('resolveProviderForRoute reuses pre-registered providers and passes modelId', async () => {
    const { registerProvider, resolveProviderForRoute } = await import('../providers/registry');

    registerProvider({
      id: 'openai',
      name: 'Mock OpenAI',
      async generate(params) {
        return {
          content: 'ok',
          toolCalls: [],
          finishReason: 'stop',
          modelId: params.model || 'gpt-4o',
        };
      },
    });

    const resolved = resolveProviderForRoute({
      providerId: 'openai',
      modelId: 'gpt-4o-mini',
      slot: 'fast',
    });

    expect(resolved).toBeDefined();
    expect(resolved!.provider.id).toBe('openai');
    expect(resolved!.modelId).toBe('gpt-4o-mini');
    expect(resolved!.slot).toBe('fast');

    const response = await resolved!.provider.generate({
      messages: [{ role: 'user', content: 'hi' }],
      model: resolved!.modelId,
    });
    expect(response.modelId).toBe('gpt-4o-mini');
  });

  it('resolveProviderForRoute isolates custom apiKey/baseUrl slots from the default provider', async () => {
    const { registerProvider, resolveProviderForRoute, getProvider } = await import('../providers/registry');

    const defaultMock = {
      id: 'openai',
      name: 'Default Mock OpenAI',
      async generate() {
        return { content: 'default', toolCalls: [], finishReason: 'stop' as const, modelId: 'gpt-4o' };
      },
    };
    registerProvider(defaultMock);

    const routed = resolveProviderForRoute({
      providerId: 'openai',
      modelId: 'gpt-4o-mini',
      slot: 'fast',
      apiKey: 'sk-custom-slot',
      baseUrl: 'https://custom-gateway.local/v1',
    });

    expect(routed).toBeDefined();
    expect(routed!.provider).not.toBe(defaultMock);
    expect(routed!.modelId).toBe('gpt-4o-mini');
    // Default registry entry remains untouched
    expect(getProvider('openai')).toBe(defaultMock);
  });

  it('resolveProviderForMessage routes simple vs complex messages and respects modelOverride', async () => {
    process.env.COPILOT_FAST_PROVIDER = 'openai';
    process.env.COPILOT_FAST_MODEL = 'gpt-4o-mini';
    process.env.COPILOT_REASONING_PROVIDER = 'anthropic';
    process.env.COPILOT_REASONING_MODEL = 'claude-sonnet-4-20250514';

    const { registerProvider } = await import('../providers/registry');
    const { resolveProviderForMessage } = await import('../routing/resolve');

    registerProvider({
      id: 'openai',
      name: 'Mock OpenAI',
      async generate() {
        return { content: 'fast', toolCalls: [], finishReason: 'stop', modelId: 'gpt-4o-mini' };
      },
    });
    registerProvider({
      id: 'anthropic',
      name: 'Mock Anthropic',
      async generate() {
        return { content: 'reasoning', toolCalls: [], finishReason: 'stop', modelId: 'claude-sonnet-4-20250514' };
      },
    });

    const simple = resolveProviderForMessage({ message: 'list devices' });
    expect(simple).toBeDefined();
    expect(simple!.slot).toBe('fast');
    expect(simple!.provider.id).toBe('openai');
    expect(simple!.modelId).toBe('gpt-4o-mini');

    const complex = resolveProviderForMessage({
      message: 'analyze failure patterns and compare root cause trends',
      skillId: 'failure-analysis',
    });
    expect(complex).toBeDefined();
    expect(complex!.slot).toBe('reasoning');
    expect(complex!.provider.id).toBe('anthropic');
    expect(complex!.modelId).toBe('claude-sonnet-4-20250514');

    const overridden = resolveProviderForMessage({
      message: 'list devices',
      modelOverride: 'gpt-4o-override',
    });
    expect(overridden!.modelId).toBe('gpt-4o-override');
  });

  it('resolveProviderForMessage falls back to getDefaultProvider when no slots configured', async () => {
    delete process.env.COPILOT_FAST_PROVIDER;
    delete process.env.COPILOT_REASONING_PROVIDER;
    delete process.env.COPILOT_VISION_PROVIDER;
    delete process.env.COPILOT_LOCAL_PROVIDER;

    const { registerProvider } = await import('../providers/registry');
    const { resolveProviderForMessage } = await import('../routing/resolve');

    registerProvider({
      id: 'custom-mock',
      name: 'Fallback Provider',
      async generate() {
        return { content: 'fallback', toolCalls: [], finishReason: 'stop', modelId: 'fallback-v1' };
      },
    });

    const resolved = resolveProviderForMessage({ message: 'hello' });
    expect(resolved).toBeDefined();
    expect(resolved!.slot).toBe('default');
    expect(resolved!.provider.id).toBe('custom-mock');
  });
});

// ── Multimodal message formatting tests ───────────────────────────────────────

describe('Multimodal Vision Formatting', () => {
  const sampleParts = [
    { type: 'text' as const, text: 'Inspect this infusion pump screen:' },
    {
      type: 'image' as const,
      data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      mimeType: 'image/png' as const,
    },
  ];

  it('formats multimodal messages for OpenAI-compatible providers', async () => {
    const { buildOpenAIMessages } = await import('../providers/openai-compat');
    const result = buildOpenAIMessages({
      systemPrompt: 'Inspect medical devices.',
      messages: [
        { role: 'user', content: 'Inspect this infusion pump screen:', parts: sampleParts },
      ],
    });

    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({ role: 'system', content: 'Inspect medical devices.' });
    expect(result[1].role).toBe('user');
    expect(Array.isArray(result[1].content)).toBe(true);
    const parts = result[1].content as Array<{ type: string; text?: string; image_url?: { url: string } }>;
    expect(parts[0]).toEqual({ type: 'text', text: 'Inspect this infusion pump screen:' });
    expect(parts[1]).toEqual({
      type: 'image_url',
      image_url: { url: `data:image/png;base64,${sampleParts[1].data}` },
    });
  });

  it('formats and safely merges multimodal messages for Anthropic', async () => {
    const { buildAnthropicMessages } = await import('../providers/anthropic');
    const result = buildAnthropicMessages({
      messages: [
        { role: 'system', content: 'Context chunk' },
        { role: 'user', content: 'Inspect this infusion pump screen:', parts: sampleParts },
      ],
    });

    expect(result).toHaveLength(1);
    expect(result[0].role).toBe('user');
    expect(Array.isArray(result[0].content)).toBe(true);
    const blocks = result[0].content as Array<{ type: string; text?: string; source?: { type: string; media_type: string; data: string } }>;
    expect(blocks).toHaveLength(3);
    expect(blocks[0]).toEqual({ type: 'text', text: '[System Context]\nContext chunk' });
    expect(blocks[1]).toEqual({ type: 'text', text: 'Inspect this infusion pump screen:' });
    expect(blocks[2]).toEqual({
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data: sampleParts[1].data },
    });
  });

  it('formats multimodal messages for Google Gemini', async () => {
    const { buildGeminiContents } = await import('../providers/google');
    const result = buildGeminiContents({
      messages: [
        { role: 'user', content: 'Inspect this infusion pump screen:', parts: sampleParts },
      ],
    });

    expect(result).toHaveLength(1);
    expect(result[0].role).toBe('user');
    expect(result[0].parts).toEqual([
      { text: 'Inspect this infusion pump screen:' },
      { inlineData: { mimeType: 'image/png', data: sampleParts[1].data } },
    ]);
  });
});
