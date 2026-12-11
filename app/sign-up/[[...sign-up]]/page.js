'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plane } from 'lucide-react'
import { SignUp as ClerkSignUp } from '@clerk/nextjs'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { setDemoSessionCookie } from '@/lib/auth-cookie'
import { isClerkConfiguredClient as isClerkConfigured } from '@/lib/clerk-config'
import { useT } from '@/components/LanguageProvider'
import LanguageSwitcher from '@/components/LanguageSwitcher'

export default function SignUpPage() {
  const t = useT()
  const useClerk = isClerkConfigured()
  const [demoEmail, setDemoEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const router = useRouter()

  const handleDemoSignUp = () => {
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
    setDemoSessionCookie(demoUser.id)
    router.push('/onboarding')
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
            <h1 className="text-3xl font-bold text-slate-900">{t('auth.signUp.title')}</h1>
            <p className="mt-2 text-slate-600">{t('auth.signUp.subtitle')}</p>
          </div>

          {useClerk ? (
            <ClerkSignUp
              path="/sign-up"
              routing="path"
              signInUrl="/sign-in"
              afterSignUpUrl="/onboarding"
              afterSignInUrl="/dashboard"
              appearance={{
                elements: {
                  rootBox: 'mx-auto',
                  card: 'shadow-xl border border-slate-100',
                },
              }}
            />
          ) : (
            <Card className="shadow-xl border border-slate-100">
              <CardHeader>
                <CardTitle className="text-lg">{t('auth.signUp.demoTitle')}</CardTitle>
                <CardDescription>
                  {t('auth.signUp.demoDesc')}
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
                  onClick={handleDemoSignUp}
                  disabled={loading}
                  className="w-full bg-gradient-to-r from-indigo-600 to-blue-600"
                >
                  {loading ? t('auth.signUp.creating') : t('auth.signUp.createDemo')}
                </Button>
                <p className="text-xs text-slate-500 text-center">
                  {t('auth.signIn.demoNote')}
                </p>
                <div className="text-center text-sm">
                  <span className="text-slate-500">{t('auth.signUp.haveAccount')}</span>
                  <Link href="/sign-in" className="text-indigo-600 hover:underline">{t('auth.signIn.signInLink')}</Link>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}