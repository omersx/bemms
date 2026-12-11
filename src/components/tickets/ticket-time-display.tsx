"use client"

import { useEffect, useState } from "react"
import { useLocale, useTranslations } from "next-intl"

interface TicketTimeDisplayProps {
  reportedAt?: Date | string | null
  className?: string
}

export function TicketTimeDisplay({ reportedAt, className }: TicketTimeDisplayProps) {
  const t = useTranslations("tickets.timeDisplay")
  const locale = useLocale()
  const [formatted, setFormatted] = useState<string>("")

  useEffect(() => {
    if (!reportedAt) return

    const formatLocalRelative = (dateStr: Date | string): string => {
      const date = new Date(dateStr)
      if (isNaN(date.getTime())) return ""

      const now = Date.now()
      const diffMs = Math.max(0, now - date.getTime())
      const diffMinutes = Math.floor(diffMs / (1000 * 60))
      const diffHours = Math.floor(diffMinutes / 60)
      const diffDays = Math.floor(diffHours / 24)

      const dateLocaleStr = locale === "ar" ? "ar-EG" : undefined
      const timeStr = date.toLocaleTimeString(dateLocaleStr, { hour: "numeric", minute: "2-digit" })

      if (diffMinutes < 1) {
        return t("justNow", { time: timeStr })
      }
      if (diffMinutes < 60) {
        return t("minutesAgo", { minutes: diffMinutes, time: timeStr })
      }
      if (diffHours < 24) {
        return t("hoursAgo", { hours: diffHours, time: timeStr })
      }
      if (diffDays === 1) {
        return t("yesterday", { time: timeStr })
      }

      const dateFormatted = date.toLocaleDateString(dateLocaleStr, { month: "short", day: "numeric" })
      return t("onDate", { date: dateFormatted, time: timeStr })
    }

    setFormatted(formatLocalRelative(reportedAt))
    const interval = setInterval(() => {
      setFormatted(formatLocalRelative(reportedAt))
    }, 60000)
    return () => clearInterval(interval)
  }, [reportedAt, locale, t])

  if (!reportedAt) return null
  if (!formatted) {
    return <span className={className}>{t("recently")}</span>
  }

  return <span className={className}>{formatted}</span>
}
