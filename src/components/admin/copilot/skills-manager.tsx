'use client';

import { useState, useMemo } from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Wand2,
  Plus,
  Search,
  Eye,
  Pencil,
  Trash2,
  Download,
  Loader2,
  Sparkles,
  Wrench,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLocale } from 'next-intl';
import {
  deleteCopilotSkill,
  generateSkillDraftAction,
  saveCopilotSkill,
  toggleCopilotSkill,
  type SafeReadToolOption,
  type SafeSkillView,
} from '@/lib/actions/ai-copilot-settings';
import {
  parseSkillMarkdown,
  serializeSkillMarkdown,
  slugifySkillId,
} from '@/lib/ai/skills/markdown';
import type { SkillContextType } from '@/lib/ai/skills/types';

interface SkillsManagerProps {
  skills: SafeSkillView[];
  availableReadTools: SafeReadToolOption[];
  isSysAdmin: boolean;
  onUpdated: () => Promise<void>;
}

const CONTEXT_OPTIONS: Array<{ value: SkillContextType; labelEn: string; labelAr: string }> = [
  { value: 'device', labelEn: 'Device', labelAr: 'جهاز' },
  { value: 'ticket', labelEn: 'Ticket', labelAr: 'تذكرة' },
  { value: 'maintenance_task', labelEn: 'Maintenance Task', labelAr: 'مهمة صيانة' },
  { value: 'department', labelEn: 'Department', labelAr: 'قسم' },
  { value: 'general', labelEn: 'General', labelAr: 'عام' },
];

export function SkillsManager({
  skills,
  availableReadTools,
  isSysAdmin,
  onUpdated,
}: SkillsManagerProps) {
  const locale = useLocale();
  const isArabic = locale === 'ar';

  const [searchText, setSearchText] = useState('');
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Inspect Drawer state
  const [inspectSkill, setInspectSkill] = useState<SafeSkillView | null>(null);

  // Create / Edit Dialog state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingBuiltin, setEditingBuiltin] = useState(false);
  const [skillId, setSkillId] = useState('');
  const [skillName, setSkillName] = useState('');
  const [skillDescription, setSkillDescription] = useState('');
  const [skillKeywords, setSkillKeywords] = useState('');
  const [skillContexts, setSkillContexts] = useState<SkillContextType[]>(['device', 'general']);
  const [skillTools, setSkillTools] = useState<string[]>(['device.search', 'document.search']);
  const [skillPrompt, setSkillPrompt] = useState('');
  const [saving, setSaving] = useState(false);

  // AI Skill Creator Dialog state
  const [aiDialogOpen, setAiDialogOpen] = useState(false);
  const [aiGoal, setAiGoal] = useState('');
  const [aiTargetContext, setAiTargetContext] = useState<SkillContextType>('device');
  const [generatingDraft, setGeneratingDraft] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<SafeSkillView | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filteredSkills = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.triggerKeywords.some((k) => k.toLowerCase().includes(q)),
    );
  }, [skills, searchText]);

  const enabledCount = skills.filter((s) => s.enabled).length;

  const openCreateBlank = () => {
    setEditingBuiltin(false);
    setSkillId('');
    setSkillName('');
    setSkillDescription('');
    setSkillKeywords('');
    setSkillContexts(['device', 'general']);
    setSkillTools(['device.search', 'maintenance.search', 'document.search']);
    setSkillPrompt('');
    setEditorOpen(true);
  };

  const openEditSkill = (skill: SafeSkillView) => {
    setEditingBuiltin(skill.source === 'builtin');
    setSkillId(skill.id);
    setSkillName(skill.name);
    setSkillDescription(skill.description);
    setSkillKeywords(skill.triggerKeywords.join(', '));
    setSkillContexts(skill.relevantContextTypes.length > 0 ? skill.relevantContextTypes : ['general']);
    setSkillTools(skill.requiredTools);
    setSkillPrompt(skill.systemPromptAddition);
    setEditorOpen(true);
  };

  const handleUploadSkillMd = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.md') && !file.name.toLowerCase().endsWith('.markdown')) {
      toast.error(isArabic ? 'يرجى اختيار ملف SKILL.md بصيغة .md' : 'Please select a .md SKILL.md file');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseSkillMarkdown(text, file.name);
      setEditingBuiltin(false);
      setSkillId(parsed.id);
      setSkillName(parsed.name);
      setSkillDescription(parsed.description);
      setSkillKeywords(parsed.triggerKeywords.join(', '));
      setSkillContexts(parsed.relevantContextTypes);
      setSkillTools(parsed.requiredTools);
      setSkillPrompt(parsed.systemPromptAddition);
      toast.success(isArabic ? 'تم استيراد ملف المهارة — راجعه ثم احفظ' : 'SKILL.md imported — review fields and save');
    };
    reader.readAsText(file);
  };

  const handleToggleEnabled = async (skill: SafeSkillView, nextEnabled: boolean) => {
    if (!isSysAdmin) return;
    setTogglingId(skill.id);
    try {
      const res = await toggleCopilotSkill({ skillId: skill.id, enabled: nextEnabled });
      if (res.success) {
        toast.success(
          nextEnabled
            ? isArabic ? `تم تفعيل "${skill.name}"` : `Enabled "${skill.name}"`
            : isArabic ? `تم تعطيل "${skill.name}"` : `Disabled "${skill.name}"`,
        );
        await onUpdated();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشل تحديث حالة المهارة' : 'Failed to toggle skill');
    } finally {
      setTogglingId(null);
    }
  };

  const handleSaveSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSysAdmin) return;
    setSaving(true);

    try {
      const resolvedId = (skillId.trim() || slugifySkillId(skillName)).toLowerCase();
      const keywords = skillKeywords
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await saveCopilotSkill({
        skillId: resolvedId,
        name: skillName.trim(),
        description: skillDescription.trim(),
        enabled: true,
        triggerKeywords: keywords,
        relevantContextTypes: skillContexts.length > 0 ? skillContexts : ['general'],
        requiredTools: skillTools,
        systemPromptAddition: skillPrompt.trim(),
      });

      if (res.success) {
        toast.success(
          isArabic
            ? `تم حفظ المهارة "${res.skill.name}" وتفعيلها`
            : `Skill "${res.skill.name}" saved and activated`,
        );
        setEditorOpen(false);
        await onUpdated();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشل حفظ المهارة' : 'Failed to save skill');
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateWithAI = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSysAdmin || !aiGoal.trim()) return;
    setGeneratingDraft(true);

    try {
      const res = await generateSkillDraftAction({
        goal: aiGoal.trim(),
        targetContext: aiTargetContext,
      });

      if (res.success) {
        const d = res.draft;
        setEditingBuiltin(false);
        setSkillId(d.skillId);
        setSkillName(d.name);
        setSkillDescription(d.description);
        setSkillKeywords(d.triggerKeywords.join(', '));
        setSkillContexts(d.relevantContextTypes);
        setSkillTools(d.requiredTools);
        setSkillPrompt(d.systemPromptAddition);
        setAiDialogOpen(false);
        setAiGoal('');
        setEditorOpen(true);

        toast.success(
          res.generatedWithAI
            ? isArabic ? 'تم إنشاء مسودة المهارة بالذكاء الاصطناعي — راجعها ثم احفظ' : 'AI Skill Creator drafted the skill — review & save'
            : isArabic ? 'تم إنشاء قالب مهارة مبدئي (لا يوجد مزود AI نشط)' : 'Generated structured template draft (no LLM connected)',
        );
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشل توليد مسودة المهارة' : 'Failed to generate skill draft');
    } finally {
      setGeneratingDraft(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !isSysAdmin) return;
    setDeleting(true);
    try {
      const res = await deleteCopilotSkill(deleteTarget.id);
      if (res.success) {
        toast.success(
          res.resetToDefault
            ? isArabic ? 'تمت استعادة الإعداد الافتراضي للمهارة' : 'Built-in skill reset to code default'
            : isArabic ? 'تم حذف المهارة المخصصة' : 'Custom skill removed',
        );
        if (inspectSkill?.id === deleteTarget.id) setInspectSkill(null);
        setDeleteTarget(null);
        await onUpdated();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشل حذف المهارة' : 'Failed to delete skill');
    } finally {
      setDeleting(false);
    }
  };

  const handleDownloadSkillMd = (skill: SafeSkillView) => {
    const md = serializeSkillMarkdown({
      id: skill.id,
      name: skill.name,
      description: skill.description,
      enabled: skill.enabled,
      triggerKeywords: skill.triggerKeywords,
      relevantContextTypes: skill.relevantContextTypes,
      requiredTools: skill.requiredTools,
      systemPromptAddition: skill.systemPromptAddition,
    });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${skill.id}-SKILL.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleContext = (ctx: SkillContextType) => {
    setSkillContexts((prev) =>
      prev.includes(ctx) ? prev.filter((c) => c !== ctx) : [...prev, ctx],
    );
  };

  const toggleTool = (toolName: string) => {
    setSkillTools((prev) =>
      prev.includes(toolName) ? prev.filter((t) => t !== toolName) : [...prev, toolName],
    );
  };

  return (
    <div className="space-y-6">
      {/* ── Header & Skill Creator Card ── */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Wand2 className="h-5 w-5 text-primary" />
                {isArabic ? 'مهارات الوكيل الهندسي (Agent Skills)' : 'Installed Agent Skills'}
              </CardTitle>
              <CardDescription>
                {isArabic
                  ? 'حزم تعليمات وسير عمل تُفعّل تلقائياً حسب سياق الصفحة وسؤال المهندس. يمكن استيرادها بصيغة SKILL.md أو إنشاؤها بالذكاء الاصطناعي.'
                  : 'Declarative playbooks and tool workflows injected dynamically by user intent and page context.'}
              </CardDescription>
            </div>

            {isSysAdmin && (
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setAiDialogOpen(true)}
                  className="gap-1.5"
                >
                  <Sparkles className="h-4 w-4 text-primary" />
                  {isArabic ? 'إنشاء بالذكاء الاصطناعي' : 'Create with AI'}
                </Button>
                <Button
                  size="sm"
                  onClick={openCreateBlank}
                  className="gap-1.5"
                >
                  <Plus className="h-4 w-4" />
                  {isArabic ? 'إضافة / رفع SKILL.md' : 'Add / Upload SKILL.md'}
                </Button>
              </div>
            )}
          </div>
        </CardHeader>

        <CardContent>
          <div className="rounded-lg border bg-muted/30 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-muted-foreground">
            <div className="flex items-start gap-2">
              <Sparkles className="h-4 w-4 text-primary shrink-0 mt-0.5" />
              <span>
                {isArabic
                  ? 'يمكن لمدير النظام (SYS_ADMIN) أيضاً أن يطلب من المساعد مباشرة في المحادثة: "أنشئ مهارة جديدة لـ..." — سيقترح الوكيل المهارة عبر بطاقة موافقة آمنة قبل تفعيلها.'
                  : 'Chat Skill Creator: SYS_ADMIN users can also ask the Copilot directly in chat to design a new skill — it will always propose an approval card before activating.'}
              </span>
            </div>
            <Badge variant="secondary" className="shrink-0 w-fit">
              {enabledCount} / {skills.length} {isArabic ? 'مُفعّل' : 'active'}
            </Badge>
          </div>
        </CardContent>
      </Card>

      {/* ── Installed Skills List ── */}
      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <CardTitle className="text-base">
              {isArabic ? 'المهارات المثبتة' : 'Registered Skills'} ({filteredSkills.length})
            </CardTitle>
            <div className="relative w-full sm:w-64">
              <Search className="h-4 w-4 text-muted-foreground absolute start-2.5 top-2.5" />
              <Input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder={isArabic ? 'بحث في المهارات أو الكلمات...' : 'Search skills or keywords...'}
                className="ps-8 h-9 text-sm"
              />
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {filteredSkills.length === 0 ? (
            <div className="py-10 text-center border rounded-lg bg-muted/20 text-sm text-muted-foreground">
              {isArabic ? 'لا توجد مهارات مطابقة.' : 'No skills match your search.'}
            </div>
          ) : (
            <div className="divide-y rounded-lg border">
              {filteredSkills.map((skill) => (
                <div
                  key={skill.id}
                  className="p-4 flex flex-col md:flex-row md:items-start justify-between gap-4 hover:bg-muted/20 transition-colors"
                >
                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm">{skill.name}</span>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {skill.id}
                      </Badge>
                      <Badge variant={skill.source === 'builtin' ? 'secondary' : 'default'} className="text-[10px]">
                        {skill.source === 'builtin'
                          ? (isArabic ? 'مُدمج' : 'Built-in')
                          : (isArabic ? 'مُخصّص' : 'Custom')}
                      </Badge>
                      {!skill.enabled && (
                        <Badge variant="outline" className="text-[10px] text-muted-foreground">
                          {isArabic ? 'معطّل' : 'Disabled'}
                        </Badge>
                      )}
                    </div>

                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {skill.description}
                    </p>

                    <div className="flex flex-wrap gap-1.5 items-center pt-0.5">
                      {skill.relevantContextTypes.map((ctx) => (
                        <Badge key={ctx} variant="outline" className="text-[10px] bg-background">
                          @{ctx}
                        </Badge>
                      ))}
                      {skill.triggerKeywords.slice(0, 5).map((kw) => (
                        <Badge key={kw} variant="secondary" className="text-[10px]">
                          {kw}
                        </Badge>
                      ))}
                      {skill.triggerKeywords.length > 5 && (
                        <span className="text-[10px] text-muted-foreground">
                          +{skill.triggerKeywords.length - 5} more
                        </span>
                      )}
                    </div>

                    {skill.requiredTools.length > 0 && (
                      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground flex-wrap">
                        <Wrench className="h-3 w-3 shrink-0" />
                        <span>{skill.requiredTools.join(', ')}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-start">
                    <Switch
                      checked={skill.enabled}
                      disabled={!isSysAdmin || togglingId === skill.id}
                      onCheckedChange={(checked) => handleToggleEnabled(skill, checked)}
                      aria-label={`Toggle ${skill.name}`}
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setInspectSkill(skill)}
                      className="h-8 gap-1 text-xs"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {isArabic ? 'عرض' : 'Inspect'}
                    </Button>
                    {isSysAdmin && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        title={isArabic ? 'تعديل' : 'Edit skill'}
                        onClick={() => openEditSkill(skill)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {isSysAdmin && skill.source === 'custom' && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        title={isArabic ? 'حذف' : 'Delete skill'}
                        onClick={() => setDeleteTarget(skill)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Inspect Skill Drawer ── */}
      <Sheet open={Boolean(inspectSkill)} onOpenChange={(open) => !open && setInspectSkill(null)}>
        <SheetContent className="w-full sm:max-w-xl flex flex-col overflow-hidden">
          <SheetHeader className="border-b pb-3">
            <SheetTitle className="flex items-center gap-2">
              <Wand2 className="h-4 w-4 text-primary" />
              <span>{inspectSkill?.name}</span>
            </SheetTitle>
            <SheetDescription className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-mono text-xs">{inspectSkill?.id}</span>
              {inspectSkill && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs gap-1"
                  onClick={() => handleDownloadSkillMd(inspectSkill)}
                >
                  <Download className="h-3 w-3" />
                  SKILL.md
                </Button>
              )}
            </SheetDescription>
          </SheetHeader>

          {inspectSkill && (
            <ScrollArea className="flex-1 pe-3 mt-4">
              <div className="space-y-4 pb-6 text-xs">
                <p className="text-sm text-muted-foreground">{inspectSkill.description}</p>

                <div className="space-y-1.5">
                  <div className="font-semibold text-foreground">
                    {isArabic ? 'كلمات التفعيل:' : 'Trigger Keywords:'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {inspectSkill.triggerKeywords.map((kw) => (
                      <Badge key={kw} variant="secondary" className="text-[11px]">
                        {kw}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="font-semibold text-foreground">
                    {isArabic ? 'الأدوات المطلوبة:' : 'Required Read Tools:'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {inspectSkill.requiredTools.length > 0 ? (
                      inspectSkill.requiredTools.map((t) => (
                        <Badge key={t} variant="outline" className="font-mono text-[11px]">
                          {t}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-muted-foreground">None</span>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="font-semibold text-foreground">
                    {isArabic ? 'تعليمات النظام للمهارة:' : 'System Prompt Instructions:'}
                  </div>
                  <pre className="p-3.5 rounded-lg border bg-muted/40 font-mono text-xs whitespace-pre-wrap break-words leading-relaxed">
                    {inspectSkill.systemPromptAddition}
                  </pre>
                </div>
              </div>
            </ScrollArea>
          )}
        </SheetContent>
      </Sheet>

      {/* ── AI Skill Creator Draft Dialog ── */}
      <Dialog open={aiDialogOpen} onOpenChange={setAiDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" />
              {isArabic ? 'صانع المهارات بالذكاء الاصطناعي' : 'AI Skill Creator'}
            </DialogTitle>
            <DialogDescription>
              {isArabic
                ? 'صف ما تريد أن يتخصص فيه المساعد وسنقوم بصياغة المهارة وأدواتها للمراجعة قبل الحفظ.'
                : 'Describe the biomedical engineering workflow you want — we will draft the skill metadata, triggers, read tools, and safety instructions for your review.'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleGenerateWithAI} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="ai-skill-goal">
                {isArabic ? 'وصف المهارة المطلوبة' : 'What should this skill handle?'}
              </Label>
              <Textarea
                id="ai-skill-goal"
                required
                rows={4}
                value={aiGoal}
                onChange={(e) => setAiGoal(e.target.value)}
                placeholder={
                  isArabic
                    ? 'مثال: التحقق من سلامة جهاز الرنين المغناطيسي ومستوى الهيليوم وصمامات التفريغ قبل الصيانة'
                    : 'e.g., Inspect MRI helium levels, quench vent safety, and RF shielding maintenance procedures'
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label>{isArabic ? 'السياق الأساسي' : 'Primary BEMMS Context'}</Label>
              <div className="flex flex-wrap gap-2">
                {CONTEXT_OPTIONS.map((opt) => (
                  <Button
                    key={opt.value}
                    type="button"
                    size="sm"
                    variant={aiTargetContext === opt.value ? 'default' : 'outline'}
                    onClick={() => setAiTargetContext(opt.value)}
                    className="h-7 text-xs"
                  >
                    {isArabic ? opt.labelAr : opt.labelEn}
                  </Button>
                ))}
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAiDialogOpen(false)}>
                {isArabic ? 'إلغاء' : 'Cancel'}
              </Button>
              <Button type="submit" disabled={generatingDraft} className="gap-1.5">
                {generatingDraft ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {isArabic ? 'توليد المسودة' : 'Generate Draft'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Create / Edit / Upload SKILL.md Dialog ── */}
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Upload className="h-5 w-5 text-primary" />
              {editingBuiltin
                ? (isArabic ? 'تخصيص مهارة مدمجة' : 'Customize Built-in Skill')
                : (isArabic ? 'إضافة أو رفع مهارة (SKILL.md)' : 'Add or Upload Agent Skill (SKILL.md)')}
            </DialogTitle>
            <DialogDescription>
              {isArabic
                ? 'استورد ملف SKILL.md أو عدّل الحقول التالية لحفظ المهارة وتفعيلها فوراً.'
                : 'Import a SKILL.md file or configure declarative trigger keywords, allowed read tools, and instructions.'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveSkill} className="space-y-4">
            {!editingBuiltin && (
              <div className="rounded-lg border border-dashed p-3 bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  {isArabic ? 'استيراد من ملف SKILL.md (اختياري):' : 'Import from SKILL.md file (optional):'}
                </span>
                <Input
                  type="file"
                  accept=".md,.markdown"
                  onChange={handleUploadSkillMd}
                  className="h-8 text-xs sm:w-64"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="skill-name">{isArabic ? 'اسم المهارة' : 'Skill Name'}</Label>
                <Input
                  id="skill-name"
                  required
                  value={skillName}
                  onChange={(e) => setSkillName(e.target.value)}
                  placeholder="e.g., MRI Quench & Cryogen Safety"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="skill-id">{isArabic ? 'معرف المهارة (slug)' : 'Skill ID (slug)'}</Label>
                <Input
                  id="skill-id"
                  value={skillId}
                  disabled={editingBuiltin}
                  onChange={(e) => setSkillId(e.target.value)}
                  placeholder={slugifySkillId(skillName) || 'mri-quench-safety'}
                  className="font-mono text-xs"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="skill-desc">{isArabic ? 'الوصف المختصر' : 'Description'}</Label>
              <Input
                id="skill-desc"
                required
                value={skillDescription}
                onChange={(e) => setSkillDescription(e.target.value)}
                placeholder="One-sentence summary of when and how the Copilot uses this skill"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="skill-keywords">
                {isArabic ? 'كلمات التفعيل (مفصولة بفاصلة)' : 'Trigger Keywords (comma-separated)'}
              </Label>
              <Input
                id="skill-keywords"
                required
                value={skillKeywords}
                onChange={(e) => setSkillKeywords(e.target.value)}
                placeholder="mri, helium, quench, cryogen, cold head"
              />
            </div>

            <div className="space-y-1.5">
              <Label>{isArabic ? 'سياقات الصفحات المناسبة' : 'Relevant Page Contexts'}</Label>
              <div className="flex flex-wrap gap-3 pt-1">
                {CONTEXT_OPTIONS.map((ctx) => (
                  <label key={ctx.value} className="flex items-center gap-1.5 text-xs cursor-pointer">
                    <Checkbox
                      checked={skillContexts.includes(ctx.value)}
                      onCheckedChange={() => toggleContext(ctx.value)}
                    />
                    <span>{isArabic ? ctx.labelAr : ctx.labelEn}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>{isArabic ? 'أدوات القراءة المسموحة' : 'Allowed Read-Only Tools'}</Label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-lg border p-2.5 bg-muted/20">
                {availableReadTools.map((tool) => (
                  <label key={tool.name} className="flex items-center gap-1.5 text-xs font-mono cursor-pointer truncate">
                    <Checkbox
                      checked={skillTools.includes(tool.name)}
                      onCheckedChange={() => toggleTool(tool.name)}
                    />
                    <span className="truncate" title={tool.description}>{tool.name}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="skill-prompt">
                {isArabic ? 'تعليمات النظام وسير العمل (Markdown)' : 'Skill Instructions & Safety Rules (Markdown)'}
              </Label>
              <Textarea
                id="skill-prompt"
                required
                rows={8}
                value={skillPrompt}
                onChange={(e) => setSkillPrompt(e.target.value)}
                placeholder={'## Workflow\n1. Check device history...\n2. Consult uploaded service manual...'}
                className="font-mono text-xs"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditorOpen(false)}>
                {isArabic ? 'إلغاء' : 'Cancel'}
              </Button>
              <Button type="submit" disabled={saving} className="gap-1.5">
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {isArabic ? 'حفظ وتفعيل' : 'Save & Activate Skill'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Delete Confirmation Dialog ── */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive">
              {isArabic ? 'تأكيد حذف المهارة' : 'Delete Custom Skill'}
            </DialogTitle>
            <DialogDescription>
              {isArabic
                ? `هل تريد حذف المهارة "${deleteTarget?.name}" (${deleteTarget?.id}) نهائياً؟`
                : `Permanently delete custom skill "${deleteTarget?.name}" (${deleteTarget?.id})?`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              {isArabic ? 'إلغاء' : 'Cancel'}
            </Button>
            <Button type="button" variant="destructive" disabled={deleting} onClick={handleConfirmDelete} className="gap-1.5">
              {deleting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isArabic ? 'حذف' : 'Delete'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
