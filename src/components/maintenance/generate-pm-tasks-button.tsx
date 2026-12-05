"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Loader2, Play } from "lucide-react"
import { generateScheduledTasks } from "@/lib/actions/maintenance-plans"

export function GeneratePmTasksButton() {
  const router = useRouter()
  const [loading, setLoading] = useState(false)

  const handleGenerate = async () => {
    setLoading(true)
    try {
      const res = await generateScheduledTasks()
      if (res?.success) {
        toast.success(`Generated ${res.count || 0} due work order(s).`)
        router.refresh()
      } else {
        toast.error((res as any)?.error || "Failed to generate scheduled tasks")
      }
    } catch {
      toast.error("Failed to generate scheduled tasks")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Button variant="outline" onClick={handleGenerate} disabled={loading} className="gap-1.5">
      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
      Generate Due Tasks
    </Button>
  )
}
