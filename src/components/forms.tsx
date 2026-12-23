"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, ErrorBox, Field, inputCls, btnCls, btn2Cls, useSubmit } from "./ui.tsx";

type L = Record<string, string>; // translated labels passed from the server page

const ERR: L = { invalid_credentials: "Login / password", rate_limited: "Too many attempts. Try later.", service_frozen: "Service is temporarily unavailable.", invalid_code: "Invalid code", weak_password: "Password does not meet the rules", password_reused: "Choose a different password", invalid_invite: "Invitation is invalid or expired", country_exists: "Country already exists", username_taken: "Login already in use", country_has_active_restaurants: "Country still has active restaurants", forbidden: "Not allowed", validation_error: "Check the fields", bad_csrf: "Session expired — reload the page" };

/** Password box with a show/hide (eye) button. */
function PasswordInput({ value, onChange, autoComplete, minLength }: { value: string; onChange: (v: string) => void; autoComplete: string; minLength?: number }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <input className={inputCls + " pr-11"} type={shown ? "text" : "password"} autoComplete={autoComplete} minLength={minLength} required value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? "Hide password" : "Show password"} title={shown ? "Hide password" : "Show password"} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center opacity-70 hover:opacity-100">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" />
          <circle cx="12" cy="12" r="3" />
          {shown ? <path d="M3 3l18 18" /> : null}
        </svg>
      </button>
    </div>
  );
}

export function LoginForm({ l }: { l: L }) {
  const r = useRouter(); const s = useSubmit(ERR, l.error);
  const [username, setUsername] = useState(""); const [password, setPassword] = useState("");
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); s.run(async () => { const { next } = await api<{ next: string }>("/api/auth/login", "POST", { username, password }); r.push({ ok: "/", mfa_verify: "/mfa", mfa_enroll: "/security/enroll", password_change: "/security/password" }[next] ?? "/"); r.refresh(); }); }}>
      <Field label={l.username}><input className={inputCls} type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" required value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
      <Field label={l.password}><PasswordInput autoComplete="current-password" value={password} onChange={setPassword} /></Field>
      <ErrorBox msg={s.error} />
      <button className={btnCls} disabled={s.busy}>{s.busy ? l.loading : l.submit}</button>
    </form>
  );
}

export function MfaForm({ l, csrf }: { l: L; csrf: string }) {
  const r = useRouter(); const s = useSubmit(ERR, l.error); const [code, setCode] = useState("");
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); s.run(async () => { await api("/api/auth/mfa", "POST", { code }, csrf); r.push("/"); r.refresh(); }); }}>
      <p className="text-sm text-[var(--muted)]">{l.hint}</p>
      <Field label={l.code}><input className={inputCls} inputMode="text" autoComplete="one-time-code" autoFocus required value={code} onChange={(e) => setCode(e.target.value)} /></Field>
      <ErrorBox msg={s.error} /><button className={btnCls} disabled={s.busy}>{l.submit}</button>
    </form>
  );
}

export function EnrollForm({ l, csrf, qrSvg, secret }: { l: L; csrf: string; qrSvg: string; secret: string }) {
  const r = useRouter(); const s = useSubmit(ERR, l.error);
  const [code, setCode] = useState(""); const [codes, setCodes] = useState<string[] | null>(null);
  if (codes) return (
    <div className="space-y-4">
      <p className="text-sm">{l.recovery}</p>
      <pre className="grid grid-cols-2 gap-2 rounded-lg bg-[var(--hover)] p-4 font-mono text-sm">{codes.join("\n")}</pre>
      <button className={btnCls} onClick={() => { r.push("/"); r.refresh(); }}>{l.continue}</button>
    </div>
  );
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); s.run(async () => { const res = await api<{ recoveryCodes: string[] }>("/api/auth/mfa/enroll", "PUT", { code }, csrf); setCodes(res.recoveryCodes); }); }}>
      <p className="text-sm text-[var(--muted)]">{l.scan}</p>
      <div className="mx-auto w-48 rounded-lg bg-white p-2" dangerouslySetInnerHTML={{ __html: qrSvg }} />
      <p className="break-all text-center font-mono text-xs"><span className="block text-[var(--muted)]">{l.secret}</span>{secret}</p>
      <Field label={l.code}><input className={inputCls} inputMode="numeric" pattern="\d{6}" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value)} /></Field>
      <ErrorBox msg={s.error} /><button className={btnCls} disabled={s.busy}>{l.submit}</button>
    </form>
  );
}

export function PasswordForm({ l, csrf }: { l: L; csrf: string }) {
  const r = useRouter(); const s = useSubmit(ERR, l.error); const [cur, setCur] = useState(""); const [nw, setNw] = useState("");
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); s.run(async () => { await api("/api/auth/password", "POST", { current: cur, next: nw }, csrf); r.push("/"); r.refresh(); }); }}>
      <Field label={l.current}><PasswordInput autoComplete="current-password" value={cur} onChange={setCur} /></Field>
      <Field label={l.new}><PasswordInput autoComplete="new-password" minLength={14} value={nw} onChange={setNw} /></Field>
      <p className="text-xs text-[var(--muted)]">{l.rules}</p>
      <ErrorBox msg={s.error} /><button className={btnCls} disabled={s.busy}>{l.submit}</button>
    </form>
  );
}

export function InviteForm({ l, token }: { l: L; token: string }) {
  const s = useSubmit(ERR, l.error); const [pw, setPw] = useState(""); const [done, setDone] = useState(false);
  if (done) return <p className="text-sm">{l.done} <a className="underline" href="/login">→</a></p>;
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); s.run(async () => { await api("/api/auth/accept-invite", "POST", { token, password: pw }); setDone(true); }); }}>
      <Field label={l.new}><PasswordInput autoComplete="new-password" minLength={14} value={pw} onChange={setPw} /></Field>
      <p className="text-xs text-[var(--muted)]">{l.rules}</p>
      <ErrorBox msg={s.error} /><button className={btnCls} disabled={s.busy}>{l.submit}</button>
    </form>
  );
}

export function LogoutButton({ label, csrf }: { label: string; csrf: string }) {
  const r = useRouter();
  return <button className={btn2Cls} onClick={async () => { await api("/api/auth/logout", "POST", {}, csrf).catch(() => {}); r.push("/login"); r.refresh(); }}>{label}</button>;
}
