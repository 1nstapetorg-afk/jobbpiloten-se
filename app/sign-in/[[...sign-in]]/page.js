'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Plane } from 'lucide-react'
import { SignIn as ClerkSignIn } from '@clerk/nextjs'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { setDemoSessionCookie } from '@/lib/auth-cookie'
import { isClerkConfiguredClient as isClerkConfigured } from '@/lib/clerk-config'
import { useT } from '@/components/LanguageProvider'
import LanguageSwitcher from '@/components/LanguageSwitcher'

export default function SignInPage() {
  const t = useT()
  const searchParams = useSearchParams()
  // Allow forcing demo-mode login via ?demo=1 even when Clerk keys are
  // configured — useful for local development / when Google OAuth is
  // not available on the Clerk instance. Does not change the default
  // Clerk-first behaviour (locked by social-provider-render.test.mjs).
  const forceDemo = searchParams.get('demo') === '1'
  const useClerk = isClerkConfigured()
  const effectiveClerk = useClerk && !forceDemo
  const [demoEmail, setDemoEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const router = useRouter()

  const handleDemoSignIn = () => {
    setLoading(true)
    const email = demoEmail.trim() || 'demo@jobbpiloten.se'
    const demoUser = {
      id: 'demo-user-001',
      firstName: 'Demo',
      lastName: 'Användare',
      fullName: 'Demo Användare',
      primaryEmailAddress: { emailAddress: email },
      emailAddresses: [{ emailAddress: email, id: 'demo-email-1' }],
      imageUrl: null,
      createdAt: new Date().toISOString(),
    }
    localStorage.setItem('demoUser', JSON.stringify(demoUser))
    // 30-day cookie (helper applies `Secure` on https:, `SameSite=Lax`
    // everywhere). Centralised in `lib/auth-cookie.js` so the same
    // settings flow through the sign-in, onboarding, and
    // `DemoAuthProvider` bootstrap paths — drift in any of those
    // would silently break the "remember me" UX.
    setDemoSessionCookie(demoUser.id)
    router.push('/dashboard')
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-indigo-50 flex flex-col">
      <nav className="border-b border-slate-100 bg-white/60 backdrop-blur">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between">
          <Link href="/" className="inline-flex items-center gap-2">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-indigo-600 to-blue-600 flex items-center justify-center">
              <Plane className="w-5 h-5 text-white -rotate-45" />
            </div>
            <span className="font-bold text-lg">JobbPiloten</span>
          </Link>
          <LanguageSwitcher />
        </div>
      </nav>
      <div className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md">
          <div className="text-center mb-8">
            <h1 className="text-3xl font-bold text-slate-900">{t('auth.signIn.title')}</h1>
            <p className="mt-2 text-slate-600">{t('auth.signIn.subtitle')}</p>
          </div>

          {effectiveClerk ? (
            <>
              <ClerkSignIn
                path="/sign-in"
                routing="path"
                signUpUrl="/sign-up"
                afterSignInUrl="/dashboard"
                afterSignUpUrl="/onboarding"
                appearance={{
                  elements: {
                    rootBox: 'mx-auto',
                    card: 'shadow-xl border border-slate-100',
                  },
                }}
              />
              <p className="mt-4 text-center text-xs text-slate-500">
                Problem med Google-inloggning?{' '}
                <Link href="/sign-in?demo=1" className="text-indigo-600 hover:underline">Logga in i demoläge</Link>
              </p>
            </>
          ) : (
            <Card className="shadow-xl border border-slate-100">
              <CardHeader>
                <CardTitle className="text-lg">{t('auth.signIn.demoTitle')}</CardTitle>
                <CardDescription>
                  {t('auth.signIn.demoDesc')}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label htmlFor="demo-email">{t('auth.signIn.emailLabel')}</Label>
                  <Input
                    id="demo-email"
                    type="email"
                    value={demoEmail}
                    onChange={e => setDemoEmail(e.target.value)}
                    placeholder="demo@jobbpiloten.se"
                    className="mt-1.5"
                  />
                </div>
                <Button
                  onClick={handleDemoSignIn}
                  disabled={loading}
                  className="w-full bg-gradient-to-r from-indigo-600 to-blue-600"
                >
                  {loading ? t('auth.signIn.signingIn') : t('auth.signIn.signInDemo')}
                </Button>
                <p className="text-xs text-slate-500 text-center">
                  {t('auth.signIn.demoNote')}
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}