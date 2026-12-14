import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion, useAnimationControls } from "motion/react";
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Field } from "@/shared/components/molecules/Field";
import { HEX_CLIP } from "@/shared/components/atoms/HexAvatar";
import { useAuth } from "@/hooks/use-auth";
import { duration, ease } from "@/shared/motion";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Entrar · InterlinkedLog" }] }),
  component: LoginPage,
});

const FLOW = ["Cote", "Contrate", "Rastreie"];

/**
 * Padrão de hexágonos da marca, em linha fina. Substitui a grade quadrada:
 * mesma função de textura, mas com a forma da logo.
 */
function HexPattern() {
  return (
    <svg aria-hidden="true" className="absolute inset-0 h-full w-full opacity-[0.09]">
      <defs>
        <pattern id="hex" width="56" height="48.5" patternUnits="userSpaceOnUse">
          <path
            d="M14 0h28l14 24.25L42 48.5H14L0 24.25Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
          />
        </pattern>
        <radialGradient id="hex-fade" cx="20%" cy="85%" r="80%">
          <stop offset="0" stopColor="white" />
          <stop offset="1" stopColor="white" stopOpacity="0.15" />
        </radialGradient>
        <mask id="hex-mask">
          <rect width="100%" height="100%" fill="url(#hex-fade)" />
        </mask>
      </defs>
      <rect width="100%" height="100%" fill="url(#hex)" mask="url(#hex-mask)" />
    </svg>
  );
}

function LoginPage() {
  const { login, user, loading: checking } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const shake = useAnimationControls();

  // Já tem sessão: não faz sentido ver o login.
  useEffect(() => {
    if (!checking && user) navigate({ to: "/", replace: true });
  }, [checking, user, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await login(email, password);
      navigate({ to: "/" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Credenciais inválidas");
      // Um tremor curto, uma vez: “não deu” sem precisar ler.
      void shake.start({
        x: [0, -8, 7, -5, 3, 0],
        transition: { duration: 0.4, ease: "easeOut" },
      });
      setPassword("");
      requestAnimationFrame(() => document.getElementById("senha")?.focus());
    } finally {
      setLoading(false);
    }
  };

  const onPasswordKey = (e: KeyboardEvent<HTMLInputElement>) =>
    setCapsLock(e.getModifierState?.("CapsLock") ?? false);

  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-[1.05fr_1fr]">
      {/* Painel da marca */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-primary p-10 text-primary-foreground lg:flex xl:p-14">
        <HexPattern />
        <div className="relative flex items-center gap-3">
          <img
            src="/logo-mark.png"
            alt=""
            aria-hidden="true"
            className="h-10 w-10 shrink-0 rounded-lg bg-primary-foreground p-1.5 object-contain shadow-sm"
          />
          <span className="text-base font-semibold tracking-tight">InterlinkedLog</span>
        </div>

        <div className="relative max-w-md space-y-8">
          <motion.h1
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: ease.out }}
            className="text-3xl font-semibold leading-tight tracking-tight text-balance xl:text-4xl"
          >
            A plataforma de fretes para empresas que enviam todos os dias.
          </motion.h1>

          {/* Os três elos do produto, na mesma linguagem do fluxo dentro do app. */}
          <ol className="flex items-center" aria-label="O que você faz aqui">
            {FLOW.map((step, i) => (
              <li key={step} className="flex items-center">
                {i > 0 && (
                  <motion.span
                    aria-hidden="true"
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 0.45, ease: ease.out, delay: 0.35 + i * 0.25 }}
                    className="mx-3 h-px w-10 origin-left bg-primary-foreground/50 xl:w-14"
                  />
                )}
                <motion.span
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.35, ease: ease.out, delay: 0.2 + i * 0.25 }}
                  className="flex items-center gap-2"
                >
                  <span
                    style={{ clipPath: HEX_CLIP }}
                    className="flex h-7 w-8 items-center justify-center bg-primary-foreground text-xs font-semibold text-primary"
                  >
                    {i + 1}
                  </span>
                  <span className="text-sm font-medium">{step}</span>
                </motion.span>
              </li>
            ))}
          </ol>

          <p className="text-sm leading-relaxed text-primary-foreground/80">
            Compare o frete de todas as transportadoras, contrate em um clique e acompanhe cada
            carga até a entrega — num só lugar.
          </p>
        </div>

        <p className="relative text-xs text-primary-foreground/60">
          © {new Date().getFullYear()} InterlinkedLog
        </p>
      </aside>

      {/* Formulário */}
      <main className="flex items-center justify-center px-6 py-12">
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: duration.slow, ease: ease.out }}
          className="w-full max-w-sm"
        >
          {/* No celular o painel some: a marca aparece aqui. */}
          <img
            src="/logo.png"
            alt="InterlinkedLog"
            className="mx-auto mb-8 h-16 w-auto object-contain lg:hidden"
          />

          <div className="mb-8 space-y-1.5">
            <h2 className="text-2xl font-semibold tracking-tight">Entrar</h2>
            <p className="text-sm text-muted-foreground">Acesse o painel da sua empresa.</p>
          </div>

          <motion.form animate={shake} className="space-y-5" onSubmit={handleSubmit} noValidate>
            <Field label="E-mail">
              <Input
                id="email"
                type="email"
                autoComplete="username"
                autoFocus
                placeholder="voce@empresa.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="h-10"
              />
            </Field>

            <Field
              label="Senha"
              controlId="senha"
              hint={capsLock ? "Caps Lock está ligado." : undefined}
            >
              <div className="relative">
                <Input
                  id="senha"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyUp={onPasswordKey}
                  onKeyDown={onPasswordKey}
                  required
                  className="h-10 pr-10"
                  aria-invalid={error ? true : undefined}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  aria-pressed={showPassword}
                  className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>

            <AnimatePresence initial={false}>
              {error && (
                <motion.p
                  role="alert"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: duration.base, ease: ease.out }}
                  className="overflow-hidden"
                >
                  <span className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    {error}
                  </span>
                </motion.p>
              )}
            </AnimatePresence>

            <Button
              type="submit"
              className="group h-10 w-full"
              disabled={loading || !email || !password}
            >
              {loading ? <Loader2 className="animate-spin" /> : null}
              {loading ? "Entrando…" : "Entrar"}
              {!loading && (
                <ArrowRight className="transition-transform duration-(--dur-base) group-hover:translate-x-0.5" />
              )}
            </Button>
          </motion.form>
        </motion.div>
      </main>
    </div>
  );
}
