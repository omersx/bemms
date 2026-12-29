'use client';

import { useState, useRef, useCallback } from 'react';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  ImagePlus,
  UploadCloud,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface MatchRow {
  fileName: string;
  status: 'matched' | 'saved' | 'unmatched' | 'error';
  targetKind?: 'device' | 'model';
  matchedBy?: string;
  targetLabel?: string;
  secondaryLabel?: string;
  error?: string;
}

export function BulkPhotoUpload() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [checking, setChecking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [results, setResults] = useState<MatchRow[] | null>(null);
  const [committed, setCommitted] = useState(false);

  const acceptFiles = useCallback(async (list: FileList | File[]) => {
    const incoming = Array.from(list).filter((f) =>
      /\.(jpe?g|png|webp)$/i.test(f.name) || /^image\/(jpeg|png|webp)$/.test(f.type),
    );
    if (incoming.length === 0) {
      toast.error('Please select JPG, PNG, or WebP image files.');
      return;
    }
    const capped = incoming.slice(0, 50);
    if (incoming.length > 50) {
      toast.info('Capped to the first 50 images for this batch.');
    }

    setFiles(capped);
    setCommitted(false);
    setResults(null);
    setChecking(true);

    try {
      const fd = new FormData();
      fd.append('dryRun', 'true');
      capped.forEach((f) => fd.append('files', f));
      const res = await fetch('/api/devices/photos/bulk', { method: 'POST', body: fd });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || 'Failed to preview photo matches.');
        return;
      }
      setResults(json.results || []);
    } catch {
      toast.error('Network error while checking matches.');
    } finally {
      setChecking(false);
    }
  }, []);

  const handleUploadMatched = async () => {
    if (files.length === 0) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('dryRun', 'false');
      files.forEach((f) => fd.append('files', f));
      const res = await fetch('/api/devices/photos/bulk', { method: 'POST', body: fd });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || 'Bulk photo upload failed.');
        return;
      }
      setResults(json.results || []);
      setCommitted(true);
      toast.success(`Attached ${json.matchedOrSaved} photo(s) successfully!`);
    } catch {
      toast.error('Network error during bulk photo upload.');
    } finally {
      setUploading(false);
    }
  };

  const reset = () => {
    setFiles([]);
    setResults(null);
    setCommitted(false);
    if (inputRef.current) inputRef.current.value = '';
  };

  const matchedCount = results?.filter((r) => r.status === 'matched' || r.status === 'saved').length || 0;
  const unmatchedCount = results?.filter((r) => r.status === 'unmatched').length || 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <ImagePlus className="w-5 h-5 text-primary" />
          Bulk Device &amp; Model Photo Upload
        </CardTitle>
        <CardDescription>
          Works seamlessly with both CSV and Excel imports. Name images after an{' '}
          <span className="font-mono text-xs text-foreground">asset_number</span> (e.g.{' '}
          <span className="font-mono text-xs text-foreground">HOSP-LAB-001.jpg</span>), the CSV{' '}
          <span className="font-mono text-xs text-foreground">image_file</span> column, or a shared{' '}
          <span className="font-mono text-xs text-foreground">model</span> name (e.g.{' '}
          <span className="font-mono text-xs text-foreground">MX750.png</span> — applies to all matching units).
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => {
            if (e.target.files?.length) acceptFiles(e.target.files);
          }}
          className="hidden"
        />

        <div
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files?.length) acceptFiles(e.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          className={cn(
            'cursor-pointer rounded-xl border-2 border-dashed p-8 text-center transition-colors space-y-2',
            isDragging ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50 hover:bg-muted/30',
          )}
        >
          <UploadCloud className="w-9 h-9 mx-auto text-muted-foreground" />
          <p className="text-sm font-medium">
            Drop JPG, PNG, or WebP photos here, or click to select up to 50 files
          </p>
          <p className="text-xs text-muted-foreground">
            Max 5 MB per image · Preview matches safely before anything is saved
          </p>
        </div>

        {checking && (
          <div className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin" />
            Checking filename matches against your devices &amp; models...
          </div>
        )}

        {results && results.length > 0 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="border-emerald-400/50 text-emerald-700 dark:text-emerald-300">
                  {matchedCount} {committed ? 'saved' : 'matched'}
                </Badge>
                {unmatchedCount > 0 && (
                  <Badge variant="outline" className="border-amber-400/50 text-amber-700 dark:text-amber-300">
                    {unmatchedCount} unmatched
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={reset} className="gap-1.5">
                  <RotateCcw className="w-3.5 h-3.5" />
                  Clear
                </Button>
                {!committed && matchedCount > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={uploading}
                    onClick={handleUploadMatched}
                    className="gap-1.5"
                  >
                    {uploading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Upload {matchedCount} Matched Photo{matchedCount === 1 ? '' : 's'}
                  </Button>
                )}
              </div>
            </div>

            <div className="rounded-lg border divide-y max-h-80 overflow-y-auto">
              {results.map((row) => (
                <div key={row.fileName} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    {row.status === 'saved' || row.status === 'matched' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : row.status === 'unmatched' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-destructive shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="font-mono font-medium truncate">{row.fileName}</p>
                      <p className="text-muted-foreground truncate">
                        {row.targetLabel
                          ? `${row.targetLabel} · ${row.secondaryLabel || ''}`
                          : row.error || 'No match'}
                      </p>
                    </div>
                  </div>
                  {row.targetKind && (
                    <Badge variant={row.targetKind === 'model' ? 'secondary' : 'outline'} className="self-start sm:self-auto text-[10px] shrink-0">
                      {row.targetKind === 'model' ? 'Shared Model' : 'Unit Photo'}
                    </Badge>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
