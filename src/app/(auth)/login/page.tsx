'use client'

import { useState, Suspense } from 'react'
import { signIn } from 'next-auth/react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Eye, EyeOff, Loader2 } from 'lucide-react'
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { useTranslations } from 'next-intl'
import { getSafeCallbackUrl } from '@/lib/auth/safe-redirect'

function LoginFormContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const t = useTranslations('auth')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setLoading(true)
    setError('')

    const cleanEmail = email.trim()

    if (!cleanEmail || !password) {
      setError(t('errors.emptyFields'))
      setLoading(false)
      return
    }

    try {
      const res = await signIn('credentials', {
        email: cleanEmail,
        password,
        redirect: false,
      })
      if (res?.error) {
        if (res.error.includes('DATABASE_CONNECTION_ERROR')) {
          setError(t('errors.databaseConnection'))
        } else {
          setError(t('errors.invalidCredentials'))
        }
      } else {
        const target = getSafeCallbackUrl(searchParams.get('callbackUrl'))
        router.push(target)
        router.refresh()
      }
    } catch {
      setError(t('errors.generic'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Card className="w-full shadow-lg border-border/40" suppressHydrationWarning>
      <CardHeader className="space-y-1 text-center" suppressHydrationWarning>
        <CardTitle className="text-2xl">{t('signIn')}</CardTitle>
        <CardDescription>
          {t('signInDescription')}
        </CardDescription>
      </CardHeader>

      <form onSubmit={handleSubmit} suppressHydrationWarning>
        <CardContent className="space-y-4" suppressHydrationWarning>
          {error && (
            <div className="p-3 text-sm text-destructive-foreground bg-destructive/90 rounded-md">
              {error}
            </div>
          )}
          <div className="space-y-2" suppressHydrationWarning>
            <Label htmlFor="email">{t('usernameOrEmail')}</Label>
            <Input
              id="email"
              name="email"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              placeholder={t('usernamePlaceholder')}
              data-lpignore="true"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              suppressHydrationWarning
              required
            />
          </div>
          <div className="space-y-2" suppressHydrationWarning>
            <Label htmlFor="password">{t('password')}</Label>
            <div className="relative" suppressHydrationWarning>
              <Input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                data-lpignore="true"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                suppressHydrationWarning
                required
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute end-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                onClick={() => setShowPassword(!showPassword)}
                tabIndex={-1}
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <Eye className="h-4 w-4 text-muted-foreground" />
                )}
                <span className="sr-only">{t('togglePasswordVisibility')}</span>
              </Button>
            </div>
          </div>
        </CardContent>
        <CardFooter suppressHydrationWarning>
          <Button className="w-full" type="submit" disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="me-2 h-4 w-4 animate-spin" />
                {t('signingIn')}
              </>
            ) : (
              t('signIn')
            )}
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm text-muted-foreground">Loading...</div>}>
      <LoginFormContent />
    </Suspense>
  )
}
