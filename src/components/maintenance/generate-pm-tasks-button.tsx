"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Loader2, Play } from "lucide-react"
import { generateScheduledTasks } from "@/lib/actions/maintenance-plans"
import { useTranslations } from "next-intl"

export function GeneratePmTasksButton() {
  const router = useRouter()
  const t = useTranslations("maintenance.plansPage")
  const [loading, setLoading] = useState(false)

  const handleGenerate = async () => {
    setLoading(true)
    try {
      const res = await generateScheduledTasks()
      if (res?.success) {
        toast.success(t("generatedSuccess", { count: res.count || 0 }))
        router.refresh()
      } else {
        toast.error((res as any)?.error || t("generateFailed"))
      }
    } catch {
      toast.error(t("generateFailed"))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Button variant="outline" onClick={handleGenerate} disabled={loading} className="gap-1.5">
      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
      {t("generateDueTasks")}
    </Button>
  )
}
