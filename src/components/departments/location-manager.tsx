'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Plus,
  BedDouble,
  MapPin,
  DoorOpen,
  Layers,
  Archive,
  Edit,
  Loader2,
  Building2,
} from 'lucide-react';
import {
  createLocation,
  createLocationsBatch,
  updateLocation,
  archiveLocation,
} from '@/lib/actions/locations';

const LOCATION_TYPE_META: Record<string, { label: string; icon: typeof MapPin }> = {
  bed: { label: 'Bed', icon: BedDouble },
  bay: { label: 'Bay', icon: BedDouble },
  room: { label: 'Room', icon: DoorOpen },
  area: { label: 'Area', icon: MapPin },
  floor: { label: 'Floor', icon: Layers },
  building: { label: 'Building', icon: Building2 },
  workshop: { label: 'Workshop', icon: MapPin },
  store: { label: 'Store', icon: MapPin },
  other: { label: 'Other', icon: MapPin },
};

interface LocationItem {
  id: string;
  name: string;
  code?: string | null;
  locationType: string;
  parentLocationId?: string | null;
  status?: string | null;
}

interface LocationManagerProps {
  organizationId: string;
  hospitalId: string;
  departmentId: string;
  departmentName: string;
  departmentCode: string;
  locations: LocationItem[];
  devices: any[];
  canManage: boolean;
  onSelectLocationFilter: (locationId: string) => void;
}

export function LocationManager({
  organizationId,
  hospitalId,
  departmentId,
  departmentName,
  departmentCode,
  locations,
  devices,
  canManage,
  onSelectLocationFilter,
}: LocationManagerProps) {
  const router = useRouter();
  const [singleOpen, setSingleOpen] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<LocationItem | null>(null);
  const [loading, setLoading] = useState(false);

  // Single create/edit state
  const [locName, setLocName] = useState('');
  const [locCode, setLocCode] = useState('');
  const [locType, setLocType] = useState<'bed' | 'bay' | 'room' | 'area' | 'workshop' | 'store' | 'other'>('bed');

  // Quick batch beds state
  const [batchType, setBatchType] = useState<'bed' | 'bay' | 'room'>('bed');
  const [batchPrefix, setBatchPrefix] = useState(`${departmentCode || 'Dept'} Bed`);
  const [batchStart, setBatchStart] = useState(1);
  const [batchCount, setBatchCount] = useState(5);

  const openCreateSingle = () => {
    setEditTarget(null);
    setLocName('');
    setLocCode('');
    setLocType('bed');
    setSingleOpen(true);
  };

  const openEdit = (loc: LocationItem) => {
    setEditTarget(loc);
    setLocName(loc.name);
    setLocCode(loc.code || '');
    setLocType((['bed', 'bay', 'room', 'area', 'workshop', 'store', 'other'].includes(loc.locationType)
      ? loc.locationType
      : 'other') as any);
    setSingleOpen(true);
  };

  const handleSaveSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locName.trim()) return;
    setLoading(true);
    try {
      const res = editTarget
        ? await updateLocation(editTarget.id, {
            name: locName.trim(),
            code: locCode.trim() || null,
            locationType: locType,
          })
        : await createLocation({
            organizationId,
            hospitalId,
            departmentId,
            name: locName.trim(),
            code: locCode.trim() || null,
            locationType: locType,
          });

      if (res.success) {
        toast.success(editTarget ? 'Location updated' : 'Location added');
        setSingleOpen(false);
        router.refresh();
      } else {
        toast.error((res as any).error || 'Failed to save location');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSaveBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchPrefix.trim() || batchCount < 1) return;
    setLoading(true);
    try {
      const res = await createLocationsBatch({
        organizationId,
        hospitalId,
        departmentId,
        locationType: batchType,
        prefix: batchPrefix.trim(),
        codePrefix: `${departmentCode}-${batchType.toUpperCase()}`,
        startNumber: Number(batchStart) || 1,
        count: Number(batchCount) || 1,
        padding: 2,
      });

      if (res.success && (res as any).data) {
        const { created, skipped } = (res as any).data;
        if (created.length > 0) {
          toast.success(`Added ${created.length} ${batchType}(s)${skipped.length ? ` (${skipped.length} already existed)` : ''}`);
        } else {
          toast.info('All requested names already exist in this department.');
        }
        setBatchOpen(false);
        router.refresh();
      } else {
        toast.error((res as any).error || 'Failed to add beds');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleArchive = async (loc: LocationItem) => {
    if (!confirm(`Archive "${loc.name}"? Active devices must be moved first.`)) return;
    const res = await archiveLocation(loc.id);
    if (res.success) {
      toast.success(`Archived "${loc.name}"`);
      router.refresh();
    } else {
      toast.error((res as any).error || 'Cannot archive location');
    }
  };

  const unassignedCount = devices.filter((d) => !d.locationId).length;
  const previewNames = Array.from({ length: Math.min(Math.max(batchCount, 0), 3) }, (_, i) =>
    `${batchPrefix.trim()} ${String((Number(batchStart) || 1) + i).padStart(2, '0')}`
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <p className="text-xs sm:text-sm text-muted-foreground">
          Organize {departmentName} into rooms, bays, and beds. Click any card to view its equipment.
        </p>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setBatchOpen(true)} className="gap-1.5 min-h-[38px]">
              <BedDouble className="w-4 h-4" />
              Quick Add Beds
            </Button>
            <Button type="button" size="sm" onClick={openCreateSingle} className="gap-1.5 min-h-[38px]">
              <Plus className="w-4 h-4" />
              Add Room / Bed
            </Button>
          </div>
        )}
      </div>

      {locations.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="py-10 text-center space-y-3">
            <BedDouble className="w-10 h-10 mx-auto text-muted-foreground/50" />
            <p className="text-base font-medium">No rooms or beds configured yet</p>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              {canManage
                ? 'Use "Quick Add Beds" to create Bed 01–05 in one click, or add rooms and shared stations like Pump Pool or Stat Lab.'
                : 'Admins and Biomedical Managers can configure rooms and beds for this department.'}
            </p>
            {unassignedCount > 0 && (
              <p className="text-xs text-muted-foreground">
                {unassignedCount} device(s) are currently using free-text or main department area.
              </p>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {locations.map((loc) => {
            const assigned = devices.filter((d) => d.locationId === loc.id);
            const issues = assigned.filter((d) => d.currentStatusCode !== 'operational' && d.currentStatusCode !== 'standby').length;
            const meta = LOCATION_TYPE_META[loc.locationType] || LOCATION_TYPE_META.other;
            const Icon = meta.icon;

            return (
              <Card
                key={loc.id}
                className="border hover:border-primary/40 hover:shadow-sm transition-all"
              >
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectLocationFilter(loc.id)}
                      className="text-start flex items-start gap-2 min-w-0 flex-1 group"
                    >
                      <div className="p-2 rounded-lg bg-primary/10 text-primary shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="font-semibold text-sm truncate group-hover:text-primary transition-colors">
                          {loc.name}
                        </h4>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <Badge variant="outline" className="text-[11px] font-normal">
                            {meta.label}
                          </Badge>
                          {loc.code && (
                            <span className="font-mono text-[11px] text-muted-foreground truncate">
                              {loc.code}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    {canManage && (
                      <div className="flex items-center gap-0.5 shrink-0">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          title="Edit"
                          onClick={() => openEdit(loc)}
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          title="Archive"
                          onClick={() => handleArchive(loc)}
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectLocationFilter(loc.id)}
                    className="w-full flex items-center justify-between text-xs pt-2 border-t text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <span>{assigned.length} {assigned.length === 1 ? 'device' : 'devices'}</span>
                    {issues > 0 ? (
                      <span className="text-amber-600 dark:text-amber-400 font-medium">
                        {issues} attention
                      </span>
                    ) : (
                      <span className="text-primary">View →</span>
                    )}
                  </button>
                </CardContent>
              </Card>
            );
          })}

          {unassignedCount > 0 && (
            <Card className="border-dashed">
              <CardContent className="p-4 h-full flex flex-col justify-between gap-3">
                <div className="flex items-start gap-2">
                  <div className="p-2 rounded-lg bg-muted text-muted-foreground shrink-0">
                    <MapPin className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-semibold text-sm">Unassigned / Floor Pool</h4>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Devices not yet linked to a structured bed or room.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectLocationFilter('__unassigned__')}
                  className="w-full flex items-center justify-between text-xs pt-2 border-t text-muted-foreground hover:text-foreground"
                >
                  <span>{unassignedCount} {unassignedCount === 1 ? 'device' : 'devices'}</span>
                  <span className="text-primary">View →</span>
                </button>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Single Add / Edit Dialog */}
      <Dialog open={singleOpen} onOpenChange={setSingleOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <form onSubmit={handleSaveSingle} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{editTarget ? 'Edit Room / Bed' : 'Add Room / Bed'}</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div>
                <Label htmlFor="loc-type" className="text-xs">Type</Label>
                <select
                  id="loc-type"
                  value={locType}
                  onChange={(e) => setLocType(e.target.value as any)}
                  className="w-full mt-1 rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="bed">Bed</option>
                  <option value="bay">Bay</option>
                  <option value="room">Room</option>
                  <option value="area">Area / Pool (e.g. Pump Pool)</option>
                  <option value="store">Store</option>
                  <option value="workshop">Workshop</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <Label htmlFor="loc-name" className="text-xs">Name *</Label>
                <Input
                  id="loc-name"
                  value={locName}
                  onChange={(e) => setLocName(e.target.value)}
                  placeholder="e.g. ICU Bed 01, Stat Lab Station"
                  className="mt-1"
                  required
                />
              </div>
              <div>
                <Label htmlFor="loc-code" className="text-xs">Short Code (Optional)</Label>
                <Input
                  id="loc-code"
                  value={locCode}
                  onChange={(e) => setLocCode(e.target.value)}
                  placeholder={`e.g. ${departmentCode}-BED-01`}
                  className="mt-1 font-mono text-xs"
                />
              </div>
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" size="sm" onClick={() => setSingleOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={loading}>
                {loading && <Loader2 className="w-3.5 h-3.5 me-1.5 animate-spin" />}
                {editTarget ? 'Save Changes' : 'Add Location'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Quick Batch Beds Generator Dialog */}
      <Dialog open={batchOpen} onOpenChange={setBatchOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <form onSubmit={handleSaveBatch} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Quick Add Beds / Rooms</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="batch-type" className="text-xs">Type</Label>
                  <select
                    id="batch-type"
                    value={batchType}
                    onChange={(e) => {
                      const val = e.target.value as 'bed' | 'bay' | 'room';
                      setBatchType(val);
                      setBatchPrefix(`${departmentCode || 'Dept'} ${val.charAt(0).toUpperCase() + val.slice(1)}`);
                    }}
                    className="w-full mt-1 rounded-md border border-input bg-background px-3 py-2 text-sm"
                  >
                    <option value="bed">Bed</option>
                    <option value="bay">Bay</option>
                    <option value="room">Room</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="batch-count" className="text-xs">How many? (1–50)</Label>
                  <Input
                    id="batch-count"
                    type="number"
                    min={1}
                    max={50}
                    value={batchCount}
                    onChange={(e) => setBatchCount(Math.min(50, Math.max(1, Number(e.target.value) || 1)))}
                    className="mt-1"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <Label htmlFor="batch-prefix" className="text-xs">Name Prefix *</Label>
                  <Input
                    id="batch-prefix"
                    value={batchPrefix}
                    onChange={(e) => setBatchPrefix(e.target.value)}
                    placeholder="e.g. ICU Bed"
                    className="mt-1"
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="batch-start" className="text-xs">Start #</Label>
                  <Input
                    id="batch-start"
                    type="number"
                    min={1}
                    max={999}
                    value={batchStart}
                    onChange={(e) => setBatchStart(Math.max(1, Number(e.target.value) || 1))}
                    className="mt-1"
                  />
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-muted/50 border text-xs text-muted-foreground">
                Preview:{' '}
                <span className="font-mono text-foreground">
                  {previewNames.join(', ')}
                  {batchCount > 3 ? ` ... ${batchPrefix.trim()} ${String((Number(batchStart) || 1) + batchCount - 1).padStart(2, '0')}` : ''}
                </span>
              </div>
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" size="sm" onClick={() => setBatchOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={loading}>
                {loading && <Loader2 className="w-3.5 h-3.5 me-1.5 animate-spin" />}
                Create {batchCount} {batchType}{batchCount === 1 ? '' : 's'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
