'use client';

import Link from 'next/link';
import React, { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { LogIn, AlertTriangle, Loader2, ShieldCheck, Eye, EyeOff } from 'lucide-react';
import Navbar from '../../components/Navbar';
import Footer from '../../components/Footer';
import { useAuth } from '../../components/AuthProvider';
import { isAdminPath, safeRedirect } from '../../lib/safe-redirect';
import { MARKET_STUDY_MODE } from '../../lib/market-mode';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const redirect = safeRedirect(searchParams.get('redirect'));
  const isAdminRedirect = isAdminPath(redirect);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);

    try {
      const logged = await login(email, password);
      const redirectTo = safeRedirect(searchParams.get('redirect'));

      // Un acheteur qui visait l'administration doit le savoir tout de suite,
      // plutot d'etre renvoye silencieusement vers son suivi.
      if (isAdminPath(redirectTo) && logged.role !== 'ADMIN') {
        setError(
          'Ce compte ne dispose pas des droits administrateur. Utilisez un compte promoteur pour accéder à cet espace.',
        );
        return;
      }

      if (redirectTo) {
        router.push(redirectTo);
      } else {
        router.push(logged.role === 'ADMIN' ? '/admin' : '/suivi');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connexion impossible.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-ink-card border border-paper/30 rounded-lg max-w-md w-full p-6 sm:p-8 relative shadow-2xl">
      <div className="flex items-center gap-2 text-xs font-mono text-sand mb-1">
        <ShieldCheck className="w-4 h-4 text-lagoon-light" />
        <span>{isAdminRedirect ? 'ESPACE PROMOTEUR SÉCURISÉ' : 'ESPACE ACQUÉREUR SÉCURISÉ'}</span>
      </div>

      <h1 className="font-serif text-2xl font-semibold text-paper mb-2">Connexion</h1>
      <p className="text-xs text-paper/70 font-mono mb-6">
        {isAdminRedirect
          ? 'Accédez à l’administration du projet Les Terrasses.'
          : MARKET_STUDY_MODE
            ? 'Accédez à votre espace personnel.'
            : 'Accédez à votre suivi de logement et à votre échéancier de paiement.'}
      </p>

      {error && (
        <div className="flex items-center gap-2 text-xs text-laterite-light bg-laterite/15 border border-laterite/40 rounded p-3 mb-4 font-mono">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block font-mono text-xs text-paper/60 uppercase mb-1">Email</label>
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="vous@exemple.com"
            className="w-full bg-paper/5 border border-paper/20 rounded p-2.5 text-sm text-paper font-sans focus:border-laterite-light outline-none"
          />
        </div>

        <div>
          <label className="block font-mono text-xs text-paper/60 uppercase mb-1">Mot de passe</label>
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full bg-paper/5 border border-paper/20 rounded p-2.5 pr-10 text-sm text-paper font-sans focus:border-laterite-light outline-none"
            />
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-paper/40 hover:text-paper/70 transition-colors p-1"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <div className="text-right mt-2">
            <a href="/forgot-password" className="text-xs text-lagoon-light hover:underline font-mono">
              Mot de passe oublié ?
            </a>
          </div>
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full bg-laterite hover:bg-laterite-light text-paper font-mono text-xs py-3.5 rounded transition-all mt-4 font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" /> Connexion…
            </>
          ) : (
            <>
              <LogIn className="w-4 h-4" /> Se connecter
            </>
          )}
        </button>
      </form>

      {isAdminRedirect ? (
        <p className="mt-5 text-center font-mono text-xs text-paper/50">
          Accès réservé au promoteur. Retour au{' '}
          <Link prefetch={false} href="/" className="text-lagoon-light hover:underline">
            site public
          </Link>
          .
        </p>
      ) : (
        <p className="mt-5 text-center font-mono text-xs text-paper/60">
          Pas encore de compte ?{' '}
          <a href="/register" className="text-lagoon-light hover:underline">
            Créer un compte
          </a>
        </p>
      )}
    </div>
  );
}

export default function LoginPage() {
  return (
    <main className="min-h-screen bg-ink text-paper flex flex-col">
      <Navbar variant="dark" />
      <div className="flex-1 flex items-center justify-center p-4">
        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>
      </div>
      <Footer />
    </main>
  );
}
