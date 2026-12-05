import { ReactNode } from "react";

interface PageHeaderProps {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
}

export function PageHeader({ title, description, children }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 sm:gap-4 mb-4 sm:mb-6 min-w-0 w-full">
      <div className="min-w-[min(100%,220px)] flex-1">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground break-words">{title}</h1>
        {description && <div className="text-muted-foreground mt-1 text-sm">{description}</div>}
      </div>
      {children && <div className="flex items-center gap-2 flex-wrap max-w-full">{children}</div>}
    </div>
  );
}

