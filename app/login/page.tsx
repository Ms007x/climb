'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { friendly, supabase } from '@/lib/db';
import { Climber } from '@/components/Climber';
import { Field, btnCls, inputCls } from '@/components/ui';

// Email + password, not magic links: on iPhone a link opens Safari, not the installed app.
export default function Login() {
  const router = useRouter();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const { data, error } = mode === 'in'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password, options: { emailRedirectTo: location.origin } });
    setBusy(false);
    if (error) return setMsg(friendly(error.message));
    if (data.session) router.replace('/');
    else setMsg('Check your email to confirm the account, then sign in here.');
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 py-10">
      <div className="hop"><Climber mood="happy" wave size={96} /></div>
      <h1 className="sign mt-4 text-6xl">Climb</h1>
      <p className="mt-2 text-[16px] text-ink2">Every minute you study is a metre up. Sign in to pick up where you left off.</p>
      <form onSubmit={submit} className="mt-7 flex flex-col gap-4">
        <Field label="Email"><input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} /></Field>
        <Field label="Password">
          <input type="password" required minLength={6} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} />
        </Field>
        {msg && <p role="alert" className="text-[15px] text-ink2">{msg}</p>}
        <button disabled={busy} className={btnCls}>{busy ? 'One moment…' : mode === 'in' ? 'Sign in' : 'Create account'}</button>
        <button type="button" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setMsg(''); }} className="min-h-11 text-[15px] font-bold underline underline-offset-4">
          {mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in'}
        </button>
      </form>
    </main>
  );
}
