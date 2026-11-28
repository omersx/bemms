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
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
  BookOpen,
  Search,
  RefreshCw,
  Plus,
  FileText,
  Eye,
  Trash2,
  FolderOpen,
  Upload,
  Loader2,
  Plug,
  ArrowRight,
  Layers,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLocale } from 'next-intl';
import {
  deleteKnowledgeBaseDocument,
  getKnowledgeBaseDocumentDetail,
  reindexKnowledgeBase,
  saveKnowledgeBaseDocument,
  type CopilotSettingsView,
  type KBDocumentDetailView,
  type SafeMCPServerView,
} from '@/lib/actions/ai-copilot-settings';
import type { DocumentCategory } from '@/lib/ai/knowledge/documents/types';

interface KnowledgeBaseBrowserProps {
  knowledgeBase: CopilotSettingsView['knowledgeBase'];
  mcpServers: SafeMCPServerView[];
  isSysAdmin: boolean;
  onUpdated: () => Promise<void>;
  onJumpToMCP: () => void;
}

const CATEGORIES: Array<{ value: DocumentCategory; labelEn: string; labelAr: string }> = [
  { value: 'sop', labelEn: 'Standard Operating Procedure (SOP)', labelAr: 'إجراءات تشغيل قياسية (SOP)' },
  { value: 'manufacturer-manual', labelEn: 'Manufacturer Manual', labelAr: 'دليل الشركة المصنعة' },
  { value: 'troubleshooting', labelEn: 'Troubleshooting Guide', labelAr: 'دليل تشخيص الأعطال' },
  { value: 'training', labelEn: 'Training Material', labelAr: 'مادة تدريبية' },
  { value: 'regulatory', labelEn: 'Regulatory & Compliance', labelAr: 'اللوائح والامتثال' },
  { value: 'reference', labelEn: 'App & Reference Guide', labelAr: 'دليل مرجعي وتطبيقي' },
];

function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function parseClientMarkdownUpload(raw: string): {
  title?: string;
  category?: DocumentCategory;
  equipmentTypes?: string;
  keywords?: string;
  body: string;
} {
  const match = raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n([\s\S]*)$/);
  if (!match) return { body: raw };

  const [, fmRaw, body] = match;
  const fields: Record<string, string> = {};
  for (const line of fmRaw.split('\n')) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim().replace(/^["'\[]+|["'\]]+$/g, '');
    fields[key] = val;
  }

  const validCategories = new Set<string>(CATEGORIES.map((c) => c.value));
  return {
    title: fields.title,
    category: validCategories.has(fields.category) ? (fields.category as DocumentCategory) : undefined,
    equipmentTypes: fields.equipment_types?.replace(/["']/g, ''),
    keywords: fields.keywords?.replace(/["']/g, ''),
    body: body.trim(),
  };
}

export function KnowledgeBaseBrowser({
  knowledgeBase,
  mcpServers,
  isSysAdmin,
  onUpdated,
  onJumpToMCP,
}: KnowledgeBaseBrowserProps) {
  const locale = useLocale();
  const isArabic = locale === 'ar';

  const [searchText, setSearchText] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [reindexing, setReindexing] = useState(false);

  // Preview Drawer state
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<KBDocumentDetailView | null>(null);
  const [previewRawMode, setPreviewRawMode] = useState(false);

  // Upload / Create Dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docFilename, setDocFilename] = useState('');
  const [docCategory, setDocCategory] = useState<DocumentCategory>('sop');
  const [docEquipmentTypes, setDocEquipmentTypes] = useState('');
  const [docKeywords, setDocKeywords] = useState('');
  const [docBody, setDocBody] = useState('');
  const [docOverwrite, setDocOverwrite] = useState(false);
  const [savingDoc, setSavingDoc] = useState(false);

  // Delete confirmation state
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filteredDocs = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return knowledgeBase.documents.filter((doc) => {
      if (selectedCategory !== 'all' && doc.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        doc.title.toLowerCase().includes(q) ||
        doc.id.toLowerCase().includes(q) ||
        doc.equipmentTypes.some((e) => e.toLowerCase().includes(q))
      );
    });
  }, [knowledgeBase.documents, searchText, selectedCategory]);

  const filesystemServers = useMemo(
    () => mcpServers.filter((s) => s.presetId === 'filesystem'),
    [mcpServers],
  );

  const handleReindex = async () => {
    setReindexing(true);
    try {
      const res = await reindexKnowledgeBase();
      if (res.success) {
        toast.success(
          isArabic
            ? `تمت إعادة فهرسة ${res.totalDocuments} مستنداً (${res.totalSections} قسماً)`
            : `Re-indexed ${res.totalDocuments} documents (${res.totalSections} sections)`,
        );
        await onUpdated();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشلت إعادة الفهرسة' : 'Re-index failed');
    } finally {
      setReindexing(false);
    }
  };

  const handleOpenPreview = async (docId: string) => {
    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewRawMode(false);
    try {
      const res = await getKnowledgeBaseDocumentDetail(docId);
      if (res.success) {
        setPreviewDoc(res.data);
      } else {
        toast.error(res.error);
        setPreviewOpen(false);
      }
    } catch {
      toast.error(isArabic ? 'تعذر تحميل المستند' : 'Failed to load document');
      setPreviewOpen(false);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleFileUploadSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.md') && !file.name.toLowerCase().endsWith('.markdown')) {
      toast.error(isArabic ? 'يرجى اختيار ملف بصيغة .md فقط' : 'Please select a .md markdown file');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseClientMarkdownUpload(text);
      const baseSlug = file.name.replace(/\.(md|markdown)$/i, '');
      setDocFilename(slugifyTitle(baseSlug) || 'uploaded-doc');
      if (parsed.title) setDocTitle(parsed.title);
      else if (!docTitle) setDocTitle(baseSlug.replace(/[-_]/g, ' '));
      if (parsed.category) setDocCategory(parsed.category);
      if (parsed.equipmentTypes) setDocEquipmentTypes(parsed.equipmentTypes);
      if (parsed.keywords) setDocKeywords(parsed.keywords);
      setDocBody(parsed.body);
    };
    reader.readAsText(file);
  };

  const handleCreateDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSysAdmin) return;
    setSavingDoc(true);

    try {
      const equipmentTypes = docEquipmentTypes
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const keywords = docKeywords
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const finalFilename = (docFilename.trim() || slugifyTitle(docTitle) || 'document')
        .toLowerCase()
        .replace(/\.md$/i, '');

      const res = await saveKnowledgeBaseDocument({
        title: docTitle.trim(),
        category: docCategory,
        filename: finalFilename,
        equipmentTypes,
        keywords,
        body: docBody,
        overwrite: docOverwrite,
      });

      if (res.success) {
        toast.success(
          isArabic
            ? `تم حفظ المستند "${res.documentId}" وفهرسته بنجاح`
            : `Document "${res.documentId}" saved and indexed`,
        );
        setCreateOpen(false);
        setDocTitle('');
        setDocFilename('');
        setDocEquipmentTypes('');
        setDocKeywords('');
        setDocBody('');
        setDocOverwrite(false);
        await onUpdated();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشل حفظ المستند' : 'Failed to save document');
    } finally {
      setSavingDoc(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTargetId || !isSysAdmin) return;
    setDeleting(true);
    try {
      const res = await deleteKnowledgeBaseDocument(deleteTargetId);
      if (res.success) {
        toast.success(isArabic ? 'تم حذف المستند' : 'Document removed from knowledge base');
        if (previewDoc?.id === deleteTargetId) {
          setPreviewOpen(false);
          setPreviewDoc(null);
        }
        setDeleteTargetId(null);
        await onUpdated();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشل حذف المستند' : 'Failed to delete document');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* ── Filesystem MCP & Local Storage Context Card ── */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <FolderOpen className="h-5 w-5 text-primary" />
                {isArabic ? 'دليل قاعدة المعرفة والملفات المحلية' : 'Knowledge Base & Local Filesystem'}
              </CardTitle>
              <CardDescription>
                {isArabic
                  ? 'المستندات مفهرسة محلياً للبحث الدلالي من قِبل المساعد الطبي وتتوفر عبر أدوات المعرفة.'
                  : 'Markdown SOPs, manufacturer manuals, and troubleshooting guides indexed for the Engineering Copilot.'}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleReindex}
                disabled={reindexing}
                className="gap-1.5"
              >
                <RefreshCw className={`h-4 w-4 ${reindexing ? 'animate-spin' : ''}`} />
                {isArabic ? 'إعادة الفهرسة' : 'Re-index'}
              </Button>
              {isSysAdmin && (
                <Button
                  size="sm"
                  onClick={() => setCreateOpen(true)}
                  className="gap-1.5"
                >
                  <Plus className="h-4 w-4" />
                  {isArabic ? 'إضافة / رفع مستند' : 'Add / Upload Doc'}
                </Button>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          <div className="rounded-lg border bg-muted/30 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 font-medium text-foreground">
                <span>{isArabic ? 'مسار قاعدة المعرفة:' : 'Disk Directory:'}</span>
                <code className="px-1.5 py-0.5 rounded bg-background border font-mono text-[11px] truncate">
                  {knowledgeBase.rootPath}
                </code>
              </div>
              <div className="text-muted-foreground flex items-center gap-2 flex-wrap">
                <Plug className="h-3.5 w-3.5 text-primary shrink-0" />
                {filesystemServers.length > 0 ? (
                  <span>
                    {isArabic
                      ? `خادم ملفات MCP مُعد (${filesystemServers.map((s) => s.name).join(', ')})`
                      : `Filesystem MCP active (${filesystemServers.map((s) => `${s.name}: ${(s.allowedDirectories || []).join(', ') || 'configured'}`).join('; ')})`}
                  </span>
                ) : (
                  <span>
                    {isArabic
                      ? 'لم يتم ربط خادم Filesystem MCP بعد — يمكن إضافته لتصفح مجلدات الصيانة الخارجية.'
                      : 'No Filesystem MCP server attached yet — configure one in the MCP Servers tab to expose additional directories.'}
                  </span>
                )}
              </div>
            </div>

            <Button variant="ghost" size="sm" onClick={onJumpToMCP} className="shrink-0 gap-1 text-xs">
              {isArabic ? 'إدارة Filesystem MCP' : 'Configure Filesystem MCP'}
              <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* ── Document Browser Card ── */}
      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <CardTitle className="flex items-center gap-2 text-base">
                <BookOpen className="h-4 w-4 text-primary" />
                {isArabic ? 'المستندات المفهرسة' : 'Indexed Documents'}
              </CardTitle>
              <Badge variant="secondary">
                {filteredDocs.length} / {knowledgeBase.totalDocuments}
              </Badge>
              <span className="text-xs text-muted-foreground">
                · {knowledgeBase.totalWords.toLocaleString()} {isArabic ? 'كلمة' : 'words'}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 w-full md:w-auto">
              <div className="relative flex-1 sm:w-64">
                <Search className="h-4 w-4 text-muted-foreground absolute start-2.5 top-2.5" />
                <Input
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder={isArabic ? 'بحث في العناوين أو الأجهزة...' : 'Search titles, paths, devices...'}
                  className="ps-8 h-9 text-sm"
                />
              </div>

              <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                <SelectTrigger className="w-full sm:w-48 h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {isArabic ? 'جميع الفئات' : 'All Categories'}
                  </SelectItem>
                  {CATEGORIES.map((cat) => (
                    <SelectItem key={cat.value} value={cat.value}>
                      {isArabic ? cat.labelAr : cat.labelEn}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {filteredDocs.length === 0 ? (
            <div className="py-12 text-center border rounded-lg bg-muted/20">
              <FileText className="h-8 w-8 mx-auto text-muted-foreground/50 mb-2" />
              <p className="text-sm text-muted-foreground">
                {isArabic
                  ? 'لا توجد مستندات مطابقة لمعايير البحث.'
                  : 'No documents match your filter criteria.'}
              </p>
            </div>
          ) : (
            <div className="divide-y rounded-lg border">
              {filteredDocs.map((doc) => (
                <div
                  key={doc.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-muted/30 transition-colors"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <FileText className="h-4 w-4 text-primary shrink-0" />
                      <span className="font-medium text-sm">{doc.title}</span>
                      <Badge variant="outline" className="text-[10px] font-mono">
                        {doc.category}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
                      <span className="font-mono text-[11px]">{doc.id}</span>
                      <span>· {doc.sectionCount} {isArabic ? 'قسم' : 'sections'}</span>
                      <span>· {doc.totalWords} {isArabic ? 'كلمة' : 'words'}</span>
                      {doc.lastUpdated && <span>· {doc.lastUpdated}</span>}
                    </div>
                    {doc.equipmentTypes.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {doc.equipmentTypes.map((eqType) => (
                          <Badge key={eqType} variant="secondary" className="text-[10px]">
                            {eqType}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleOpenPreview(doc.id)}
                      className="h-8 gap-1.5 text-xs"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {isArabic ? 'معاينة' : 'Preview'}
                    </Button>
                    {isSysAdmin && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        title={isArabic ? 'حذف المستند' : 'Delete document'}
                        onClick={() => setDeleteTargetId(doc.id)}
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

      {/* ── Document Preview Drawer (Sheet) ── */}
      <Sheet open={previewOpen} onOpenChange={setPreviewOpen}>
        <SheetContent className="w-full sm:max-w-2xl flex flex-col overflow-hidden">
          <SheetHeader className="pb-2 border-b">
            <SheetTitle className="flex items-center gap-2 pe-6">
              <FileText className="h-5 w-5 text-primary shrink-0" />
              <span className="truncate">{previewDoc?.metadata.title || 'Document'}</span>
            </SheetTitle>
            <SheetDescription className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-mono text-xs">{previewDoc?.id}</span>
              {previewDoc && (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant={previewRawMode ? 'outline' : 'secondary'}
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => setPreviewRawMode(false)}
                  >
                    {isArabic ? 'الأقسام المفهرسة' : 'Indexed Sections'}
                  </Button>
                  <Button
                    type="button"
                    variant={previewRawMode ? 'secondary' : 'outline'}
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => setPreviewRawMode(true)}
                  >
                    {isArabic ? 'المصدر Markdown' : 'Raw Markdown'}
                  </Button>
                </div>
              )}
            </SheetDescription>
          </SheetHeader>

          {previewLoading ? (
            <div className="flex-1 flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
            </div>
          ) : previewDoc ? (
            <ScrollArea className="flex-1 pe-3 mt-4">
              <div className="space-y-4 pb-6">
                <div className="flex flex-wrap gap-1.5 text-xs">
                  <Badge>{previewDoc.metadata.category}</Badge>
                  {previewDoc.metadata.author && (
                    <Badge variant="outline">{previewDoc.metadata.author}</Badge>
                  )}
                  {previewDoc.metadata.keywords.map((kw) => (
                    <Badge key={kw} variant="secondary" className="text-[10px]">
                      #{kw}
                    </Badge>
                  ))}
                </div>

                {previewRawMode ? (
                  <pre className="p-4 rounded-lg border bg-muted/40 text-xs font-mono whitespace-pre-wrap break-words leading-relaxed">
                    {previewDoc.rawContent}
                  </pre>
                ) : (
                  <div className="space-y-4">
                    {previewDoc.sections.map((section) => (
                      <div key={section.index} className="rounded-lg border p-3.5 space-y-2 bg-card">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="font-semibold text-sm flex items-center gap-1.5">
                            <Layers className="h-3.5 w-3.5 text-primary shrink-0" />
                            <span>{section.headingPath}</span>
                          </h4>
                          <span className="text-[11px] text-muted-foreground shrink-0">
                            {section.wordCount} {isArabic ? 'كلمة' : 'words'}
                          </span>
                        </div>
                        <div className="text-xs text-muted-foreground whitespace-pre-wrap leading-relaxed">
                          {section.content || '—'}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </ScrollArea>
          ) : null}
        </SheetContent>
      </Sheet>

      {/* ── Upload / Author Markdown Document Dialog ── */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Upload className="h-5 w-5 text-primary" />
              {isArabic ? 'إضافة أو رفع مستند قاعدة معرفة' : 'Add or Upload Knowledge Base Document'}
            </DialogTitle>
            <DialogDescription>
              {isArabic
                ? 'ارفع ملف Markdown (.md) أو اكتب مستنداً جديداً ليتم حفظه وفهرسته تلقائياً في قاعدة المعرفة.'
                : 'Import a .md file or author a new SOP/manual. It will be saved to knowledge-base/ and indexed immediately.'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateDocument} className="space-y-4">
            {/* Optional File Picker */}
            <div className="rounded-lg border border-dashed p-3 bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                {isArabic ? 'استيراد من ملف .md محلي (اختياري):' : 'Import from local .md file (optional):'}
              </span>
              <Input
                type="file"
                accept=".md,.markdown"
                onChange={handleFileUploadSelect}
                className="h-8 text-xs sm:w-64"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="kb-title">{isArabic ? 'عنوان المستند' : 'Document Title'}</Label>
                <Input
                  id="kb-title"
                  required
                  value={docTitle}
                  onChange={(e) => {
                    setDocTitle(e.target.value);
                    if (!docFilename) {
                      // Preview auto-slug gently via placeholder
                    }
                  }}
                  placeholder={isArabic ? 'مثال: صيانة جهاز التنفس الصناعي' : 'e.g., Ventilator Calibration SOP'}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="kb-category">{isArabic ? 'الفئة' : 'Category'}</Label>
                <Select
                  value={docCategory}
                  onValueChange={(v) => setDocCategory(v as DocumentCategory)}
                >
                  <SelectTrigger id="kb-category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((cat) => (
                      <SelectItem key={cat.value} value={cat.value}>
                        {isArabic ? cat.labelAr : cat.labelEn}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="kb-filename">{isArabic ? 'اسم الملف (slug.md)' : 'Filename Slug'}</Label>
                <Input
                  id="kb-filename"
                  value={docFilename}
                  onChange={(e) => setDocFilename(e.target.value)}
                  placeholder={slugifyTitle(docTitle) || 'ventilator-calibration-sop'}
                  className="font-mono text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="kb-equip">
                  {isArabic ? 'أنواع الأجهزة (مفصولة بفاصلة)' : 'Equipment Types (comma-separated)'}
                </Label>
                <Input
                  id="kb-equip"
                  value={docEquipmentTypes}
                  onChange={(e) => setDocEquipmentTypes(e.target.value)}
                  placeholder="Ventilator, ICU Monitor"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="kb-keywords">
                {isArabic ? 'الكلمات المفتاحية (مفصولة بفاصلة)' : 'Search Keywords (comma-separated)'}
              </Label>
              <Input
                id="kb-keywords"
                value={docKeywords}
                onChange={(e) => setDocKeywords(e.target.value)}
                placeholder="calibration, flow sensor, alarm, PM"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="kb-body">{isArabic ? 'محتوى Markdown' : 'Markdown Content'}</Label>
              <Textarea
                id="kb-body"
                required
                rows={8}
                value={docBody}
                onChange={(e) => setDocBody(e.target.value)}
                placeholder={'## Overview\n\nEnter step-by-step biomedical procedure or troubleshooting notes...'}
                className="font-mono text-xs"
              />
            </div>

            <div className="flex items-center space-x-2 rtl:space-x-reverse">
              <Checkbox
                id="kb-overwrite"
                checked={docOverwrite}
                onCheckedChange={(val) => setDocOverwrite(Boolean(val))}
              />
              <Label htmlFor="kb-overwrite" className="text-xs font-normal cursor-pointer">
                {isArabic
                  ? 'السماح بالكتابة فوق المستند إذا كان الملف موجوداً مسبقاً'
                  : 'Overwrite if a document with this filename already exists in this category'}
              </Label>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                {isArabic ? 'إلغاء' : 'Cancel'}
              </Button>
              <Button type="submit" disabled={savingDoc} className="gap-1.5">
                {savingDoc && <Loader2 className="h-4 w-4 animate-spin" />}
                {isArabic ? 'حفظ وفهرسة' : 'Save & Index'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Delete Confirmation Dialog ── */}
      <Dialog open={Boolean(deleteTargetId)} onOpenChange={(open) => !open && setDeleteTargetId(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive">
              {isArabic ? 'تأكيد حذف المستند' : 'Delete Knowledge Base Document'}
            </DialogTitle>
            <DialogDescription>
              {isArabic
                ? `هل أنت متأكد من حذف "${deleteTargetId}" نهائياً من القرص وإزالته من فهرس المساعد؟`
                : `Are you sure you want to permanently remove "${deleteTargetId}" from disk and re-index?`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTargetId(null)}>
              {isArabic ? 'إلغاء' : 'Cancel'}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleting}
              onClick={handleConfirmDelete}
              className="gap-1.5"
            >
              {deleting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isArabic ? 'حذف نهائي' : 'Delete'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
