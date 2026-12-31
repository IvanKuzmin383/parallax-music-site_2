"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { trackGoal } from "@/lib/analytics"
import { ShieldCheck } from "lucide-react"
import { ParallaxLogo } from "@/components/parallax-logo"
import { Turnstile } from "@marsidev/react-turnstile"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { CABINET_ACCOUNT_BLOCKED_LOGIN_MESSAGE } from "@/lib/cabinet-account-messages"
import { readReferralCodeFromCookie } from "@/components/referral-capture"
import { getTurnstileSiteKeyClient, isTurnstileEnabledClient } from "@/lib/turnstile-config"

interface CabinetAuthPageProps {
  onAuthenticated: () => Promise<boolean>
}

export function CabinetAuthPage({ onAuthenticated }: CabinetAuthPageProps) {
  const searchParams = useSearchParams()
  const queryEmail = searchParams.get("email")?.trim() ?? ""
  const initialEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(queryEmail) ? queryEmail : ""
  const register = searchParams.get("tab") === "register" || Boolean(searchParams.get("ref")?.trim())
  return (
    <CabinetAuthForm
      key={`${register}:${initialEmail}`}
      initialEmail={initialEmail}
      register={register}
      onAuthenticated={onAuthenticated}
    />
  )
}

function CabinetAuthForm({
  onAuthenticated, initialEmail, register,
}: CabinetAuthPageProps & { initialEmail: string; register: boolean }) {
  const [email, setEmail] = useState(initialEmail)
  const [password, setPassword] = useState("")
  const [totpCode, setTotpCode] = useState("")
  const [twoFaOpen, setTwoFaOpen] = useState(false)
  const [loginLoading, setLoginLoading] = useState(false)
  const totpInputRef = useRef<HTMLInputElement>(null)
  const [registerEmail, setRegisterEmail] = useState(initialEmail)
  const [registerPassword, setRegisterPassword] = useState("")
  const [registerPasswordConfirm, setRegisterPasswordConfirm] = useState("")
  const [registerArtistName, setRegisterArtistName] = useState("")
  const [registerLoading, setRegisterLoading] = useState(false)
  const [registerCaptchaToken, setRegisterCaptchaToken] = useState<string | null>(null)
  const [registerConsentPersonalData, setRegisterConsentPersonalData] = useState(false)
  const [registerConsentPrivacy, setRegisterConsentPrivacy] = useState(false)
  const [registerConsentTerms, setRegisterConsentTerms] = useState(false)
  // Форма открывается после проверки сессии в браузере. Вкладку выбираем до первого ввода.
  const [authTab, setAuthTab] = useState<"login" | "register">(
    () => register || readReferralCodeFromCookie() ? "register" : "login"
  )
  const [emailVerifyOpen, setEmailVerifyOpen] = useState(false)
  const [emailVerifyCode, setEmailVerifyCode] = useState("")
  const [emailVerifyLoading, setEmailVerifyLoading] = useState(false)
  const [emailVerifyResendIn, setEmailVerifyResendIn] = useState(0)
  const [emailVerifyTtlMin, setEmailVerifyTtlMin] = useState(20)
  const emailCodeInputRef = useRef<HTMLInputElement>(null)
  const turnstileEnabled = isTurnstileEnabledClient()
  const turnstileSiteKey = getTurnstileSiteKeyClient()

  useEffect(() => {
    if (emailVerifyResendIn <= 0) return
    const t = window.setTimeout(() => setEmailVerifyResendIn((n) => Math.max(0, n - 1)), 1000)
    return () => window.clearTimeout(t)
  }, [emailVerifyResendIn])

  const closeTwoFa = () => {
    setTwoFaOpen(false)
    setTotpCode("")
  }

  const submitLogin = async (opts?: { totpCode?: string }) => {
    if (!email || !password) {
      toast.error("Введите email и пароль")
      return
    }
    const code = opts?.totpCode?.trim()
    if (opts && !code) {
      toast.error("Введите код 2FA")
      return
    }

    setLoginLoading(true)
    try {
      const response = await fetch("/api/cabinet/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          ...(code ? { totpCode: code } : {}),
        }),
        credentials: "include",
      })
      const data = await response.json().catch(
        () => ({} as { error?: string; requires2fa?: boolean }),
      )
      if (response.ok) {
        closeTwoFa()
        if (await onAuthenticated()) {
          toast.success("Вход выполнен успешно")
        } else {
          toast.error("Не удалось подтвердить вход. Обновите страницу или войдите снова.")
        }
      } else if (response.status === 401 && data.requires2fa) {
        setTotpCode("")
        setTwoFaOpen(true)
        window.setTimeout(() => totpInputRef.current?.focus(), 50)
      } else if (response.status === 429) {
        toast.error(data.error || "Слишком много попыток. Попробуйте позже.")
      } else if (response.status === 403) {
        toast.error(data.error || CABINET_ACCOUNT_BLOCKED_LOGIN_MESSAGE)
      } else if (twoFaOpen) {
        toast.error(data.error || "Неверный код 2FA")
        setTotpCode("")
        window.setTimeout(() => totpInputRef.current?.focus(), 50)
      } else {
        toast.error(data.error || "Неверный email или пароль")
      }
    } catch {
      toast.error("Ошибка аутентификации")
    } finally {
      setLoginLoading(false)
    }
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    await submitLogin()
  }

  const handleTwoFaSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    await submitLogin({ totpCode })
  }

  const closeEmailVerify = () => {
    if (emailVerifyLoading || registerLoading) return
    setEmailVerifyOpen(false)
    setEmailVerifyCode("")
  }

  const sendRegisterEmailCode = async (): Promise<boolean> => {
    const response = await fetch("/api/cabinet/register/send-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: registerEmail.trim(),
        captchaToken: turnstileEnabled ? registerCaptchaToken : undefined,
      }),
      credentials: "include",
    })
    const data = (await response.json().catch(() => ({}))) as {
      error?: string
      code?: string
      ttlMinutes?: number
      retryAfterSec?: number
      devCode?: string
    }
    if (response.ok) {
      if (typeof data.ttlMinutes === "number") setEmailVerifyTtlMin(data.ttlMinutes)
      setEmailVerifyResendIn(Math.max(60, data.retryAfterSec ?? 60))
      if (data.devCode) {
        toast.message(`Dev-код: ${data.devCode}`)
        setEmailVerifyCode(data.devCode)
      } else {
        toast.success("Код отправлен на почту")
      }
      return true
    }
    if (response.status === 429 && data.retryAfterSec) {
      setEmailVerifyResendIn(data.retryAfterSec)
    }
    toast.error(data.error || "Не удалось отправить код")
    return false
  }

  const completeRegister = async (emailCode: string) => {
    setRegisterLoading(true)
    try {
      const response = await fetch("/api/cabinet/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: registerEmail.trim(),
          password: registerPassword,
          artistName: registerArtistName,
          captchaToken: turnstileEnabled ? registerCaptchaToken : undefined,
          emailCode: emailCode.replace(/\s+/g, "").trim(),
          referralCode: readReferralCodeFromCookie() || undefined,
          consentPersonalData: true,
          consentPrivacyPolicy: true,
          consentTermsOfUse: true,
        }),
        credentials: "include",
      })
      const data = (await response.json().catch(() => ({}))) as {
        error?: string
        code?: string
      }
      if (response.ok) {
        setEmailVerifyOpen(false)
        setEmailVerifyCode("")
        trackGoal("register_success")
        if (await onAuthenticated()) {
          toast.success("Регистрация выполнена успешно")
        } else {
          setEmail(registerEmail)
          setPassword("")
          setAuthTab("login")
          toast.error("Аккаунт создан. Не удалось подтвердить вход. Обновите страницу или войдите с паролем.")
        }
      } else {
        toast.error(data.error || "Не удалось создать аккаунт")
      }
    } catch {
      toast.error("Ошибка регистрации")
    } finally {
      setRegisterLoading(false)
    }
  }

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!registerEmail || !registerPassword || !registerPasswordConfirm) {
      toast.error("Введите email, пароль и подтверждение пароля")
      return
    }
    if (registerPassword !== registerPasswordConfirm) {
      toast.error("Пароли не совпадают")
      return
    }
    if (registerPassword.trim().length < 10) {
      toast.error("Пароль должен быть не менее 10 символов")
      return
    }
    if (turnstileEnabled && !registerCaptchaToken) {
      toast.error("Подтвердите, что вы не робот")
      return
    }
    if (!registerConsentPersonalData || !registerConsentPrivacy || !registerConsentTerms) {
      toast.error("Подтвердите все согласия")
      return
    }
    setRegisterLoading(true)
    try {
      const sent = await sendRegisterEmailCode()
      if (!sent) return
      setEmailVerifyCode("")
      setEmailVerifyOpen(true)
      window.setTimeout(() => emailCodeInputRef.current?.focus(), 50)
    } catch {
      toast.error("Ошибка регистрации")
    } finally {
      setRegisterLoading(false)
    }
  }

  const handleEmailVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const code = emailVerifyCode.replace(/\s+/g, "").trim()
    if (!/^\d{6}$/.test(code)) {
      toast.error("Введите 6-значный код из письма")
      return
    }
    setEmailVerifyLoading(true)
    try {
      await completeRegister(code)
    } finally {
      setEmailVerifyLoading(false)
    }
  }

  const handleResendEmailCode = async () => {
    if (emailVerifyResendIn > 0 || emailVerifyLoading || registerLoading) return
    setEmailVerifyLoading(true)
    try {
      await sendRegisterEmailCode()
    } finally {
      setEmailVerifyLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md border-border">
        <CardHeader className="text-center space-y-2">
          <Link href="/" className="mx-auto w-fit" aria-label="Parallax Music">
            <ParallaxLogo alt="" className="h-9" />
          </Link>
          <CardTitle className="text-2xl">Личный кабинет</CardTitle>
          <CardDescription>
            {authTab === "register"
              ? "Создайте аккаунт. Тариф и дистрибуцию можно подключить уже в кабинете после верификации"
              : "Войдите в аккаунт артиста"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs value={authTab} onValueChange={(v) => setAuthTab(v as "login" | "register")}>
            <TabsList className="w-full grid grid-cols-2 mb-4">
              <TabsTrigger value="login">Вход</TabsTrigger>
              <TabsTrigger value="register">Регистрация</TabsTrigger>
            </TabsList>
            <TabsContent value="login">
              <form onSubmit={handleLogin} className="space-y-4">
                <Input
                  type="email"
                  placeholder="Email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value)
                    if (twoFaOpen) closeTwoFa()
                  }}
                  disabled={loginLoading}
                  autoComplete="email"
                />
                <Input
                  type="password"
                  placeholder="Пароль"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value)
                    if (twoFaOpen) closeTwoFa()
                  }}
                  disabled={loginLoading}
                  autoComplete="current-password"
                />
                <Button type="submit" className="w-full" disabled={loginLoading || twoFaOpen}>
                  {loginLoading && !twoFaOpen ? "Вход..." : "Войти"}
                </Button>
                <p className="text-center text-sm text-muted-foreground">
                  <Link href="/cabinet/forgot-password" className="underline hover:text-foreground">
                    Забыли пароль?
                  </Link>
                </p>
              </form>
            </TabsContent>
            <TabsContent value="register">
              <form onSubmit={handleRegister} className="space-y-4">
                <Input type="email" placeholder="Email" value={registerEmail} onChange={(e) => setRegisterEmail(e.target.value)} disabled={registerLoading} autoComplete="email" />
                <Input type="password" placeholder="Пароль (минимум 10 символов)" value={registerPassword} onChange={(e) => setRegisterPassword(e.target.value)} disabled={registerLoading} autoComplete="new-password" />
                <Input type="password" placeholder="Подтверждение пароля" value={registerPasswordConfirm} onChange={(e) => setRegisterPasswordConfirm(e.target.value)} disabled={registerLoading} autoComplete="new-password" />
                <Input type="text" placeholder="Имя артиста (опционально)" value={registerArtistName} onChange={(e) => setRegisterArtistName(e.target.value)} disabled={registerLoading} />
                <div className="space-y-3 rounded-md border border-border p-3 text-sm text-muted-foreground">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <Checkbox checked={registerConsentPersonalData} onCheckedChange={(v) => setRegisterConsentPersonalData(v === true)} disabled={registerLoading} className="mt-0.5" />
                    <span>
                      Согласие на обработку ПДн (
                      <Link href="/personal-data-consent" target="_blank" className="text-primary underline">подробнее</Link>)
                    </span>
                  </label>
                  <label className="flex items-start gap-3 cursor-pointer">
                    <Checkbox checked={registerConsentPrivacy} onCheckedChange={(v) => setRegisterConsentPrivacy(v === true)} disabled={registerLoading} className="mt-0.5" />
                    <span>
                      Ознакомлен с{" "}
                      <Link href="/privacy" target="_blank" className="text-primary underline">политикой конфиденциальности</Link>
                    </span>
                  </label>
                  <label className="flex items-start gap-3 cursor-pointer">
                    <Checkbox checked={registerConsentTerms} onCheckedChange={(v) => setRegisterConsentTerms(v === true)} disabled={registerLoading} className="mt-0.5" />
                    <span>
                      Согласен с{" "}
                      <Link href="/terms" target="_blank" className="text-primary underline">условиями использования</Link>
                    </span>
                  </label>
                </div>
                {turnstileEnabled && turnstileSiteKey ? (
                  <div className="flex justify-center">
                    <Turnstile siteKey={turnstileSiteKey} onSuccess={setRegisterCaptchaToken} onError={() => setRegisterCaptchaToken(null)} onExpire={() => setRegisterCaptchaToken(null)} options={{ theme: "dark" }} />
                  </div>
                ) : null}
                <Button type="submit" className="w-full" disabled={registerLoading || !registerConsentPersonalData || !registerConsentPrivacy || !registerConsentTerms}>
                  {registerLoading ? "Регистрация..." : "Зарегистрироваться"}
                </Button>
              </form>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <Dialog
        open={twoFaOpen}
        onOpenChange={(open) => {
          if (!open && !loginLoading) closeTwoFa()
        }}
      >
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5" />
              Подтверждение входа
            </DialogTitle>
            <DialogDescription>
              Введите код из приложения-аутентификатора (Google Authenticator, Яндекс Ключ и т.п.).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleTwoFaSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="login-totp">Код 2FA</Label>
              <Input
                ref={totpInputRef}
                id="login-totp"
                type="text"
                inputMode="numeric"
                placeholder="6 цифр"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\s+/g, ""))}
                disabled={loginLoading}
                autoComplete="one-time-code"
                maxLength={8}
                autoFocus
              />
            </div>
            <DialogFooter className="flex-col gap-2 sm:flex-col">
              <Button type="submit" className="w-full" disabled={loginLoading || !totpCode.trim()}>
                {loginLoading ? "Проверка..." : "Подтвердить"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                disabled={loginLoading}
                onClick={closeTwoFa}
              >
                Назад
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={emailVerifyOpen}
        onOpenChange={(open) => {
          if (!open) closeEmailVerify()
        }}
      >
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5" />
              Подтвердите почту
            </DialogTitle>
            <DialogDescription>
              Мы отправили код на{" "}
              <span className="font-medium text-foreground">{registerEmail.trim()}</span>. Код
              действует {emailVerifyTtlMin} минут. Проверьте папку "Спам", если письма нет
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleEmailVerifySubmit(e)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="register-email-code">Код из письма</Label>
              <Input
                ref={emailCodeInputRef}
                id="register-email-code"
                type="text"
                inputMode="numeric"
                placeholder="6 цифр"
                value={emailVerifyCode}
                onChange={(e) =>
                  setEmailVerifyCode(e.target.value.replace(/[^\d]/g, "").slice(0, 6))
                }
                disabled={emailVerifyLoading || registerLoading}
                autoComplete="one-time-code"
                maxLength={6}
                className="text-center text-lg tracking-[0.35em] font-semibold"
                autoFocus
              />
            </div>
            <DialogFooter className="flex-col gap-2 sm:flex-col">
              <Button
                type="submit"
                className="w-full"
                disabled={
                  emailVerifyLoading || registerLoading || emailVerifyCode.trim().length !== 6
                }
              >
                {registerLoading || emailVerifyLoading ? "Проверка..." : "Подтвердить и создать аккаунт"}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={emailVerifyLoading || registerLoading || emailVerifyResendIn > 0}
                onClick={() => void handleResendEmailCode()}
              >
                {emailVerifyResendIn > 0
                  ? `Отправить снова через ${emailVerifyResendIn} сек.`
                  : "Отправить код снова"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                disabled={emailVerifyLoading || registerLoading}
                onClick={closeEmailVerify}
              >
                Назад
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
