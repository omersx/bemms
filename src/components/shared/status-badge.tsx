'use client';

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

export type Status = "active" | "inactive" | "archived" | "invited" | "suspended" | "deactivated" | string | null | undefined;

interface StatusBadgeProps {
  status?: Status;
  className?: string;
}

export function StatusBadge({ status, className }: StatusBadgeProps) {
  const t = useTranslations('common');
  const displayStatus = status || "unknown";
  const normalizedStatus = displayStatus.toLowerCase();

  let variant: "default" | "secondary" | "destructive" | "outline" = "default";

  switch (normalizedStatus) {
    case "active":
    case "operational":
      variant = "default";
      break;
    case "inactive":
    case "invited":
    case "standby":
    case "waiting_for_parts":
      variant = "secondary";
      break;
    case "archived":
    case "decommissioned":
      variant = "outline";
      break;
    case "suspended":
    case "deactivated":
    case "out_of_service":
      variant = "destructive";
      break;
    default:
      variant = "secondary";
  }

  const camelKey = normalizedStatus.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
  const statusKey = `status.${camelKey}`;
  const fallbackLabel = displayStatus.replace(/_/g, " ");
  let localizedLabel = fallbackLabel;
  if (typeof (t as any).has !== "function" || (t as any).has(statusKey)) {
    try {
      const translated = t(statusKey as any);
      if (translated && !translated.startsWith("status.") && !translated.startsWith("common.status.")) {
        localizedLabel = translated;
      }
    } catch {
      localizedLabel = fallbackLabel;
    }
  }

  return (
    <Badge variant={variant} className={cn("capitalize", className)}>
      {localizedLabel}
    </Badge>
  );
}
