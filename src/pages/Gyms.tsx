import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Search } from 'lucide-react';
import { useApi, useMeta } from '../lib/ctx';
import { Empty, Loading } from '../components/ui';
import { Logo } from '../components/Layout';

interface Listing { name: string; slug: string; city: string | null; tagline: string | null; logo: string | null; primaryColor: string; currency: string; fromPrice: number | null }

/** Public directory of gyms that chose to be listed. A member's own branded app never shows other gyms. */
export default function Gyms() {
  const { platformName } = useMeta();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const { data, loading } = useApi<Listing[]>(`/public/gyms${term ? `?q=${encodeURIComponent(term)}` : ''}`);

  return (
    <div className="min-h-dvh">
      <header className="safe-top border-b border-line"><div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-5"><Link to="/"><Logo name={platformName} /></Link><Link to="/login" className="btn btn-outline btn-sm">Sign in</Link></div></header>
      <main className="mx-auto max-w-5xl px-5 py-10">
        <h1 className="display text-3xl uppercase sm:text-4xl">Find a gym</h1>
        <p className="mt-2 text-sm text-muted">Gyms on {platformName} that have chosen to be listed.</p>
        <div className="relative mt-6 max-w-md"><Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" /><input className="input pl-10" placeholder="Search by gym name or city" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {loading ? <Loading /> : !data?.length ? <div className="card mt-6"><Empty icon={MapPin} title={term ? 'No gyms match that search' : 'No gyms are listed yet'} /></div> : (
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.map((g) => (
              <li key={g.slug}>
                <Link to={`/g/${g.slug}`} className="card block h-full p-5 hover:border-white/20" style={{ borderTopColor: g.primaryColor, borderTopWidth: 3 }}>
                  <div className="flex items-center gap-3">
                    {g.logo ? <img src={g.logo} alt="" className="h-11 w-11 rounded-xl object-cover" /> : <span className="display flex h-11 w-11 items-center justify-center rounded-xl text-lg text-black" style={{ background: g.primaryColor }}>{g.name[0]}</span>}
                    <div className="min-w-0"><p className="truncate font-semibold">{g.name}</p>{g.city && <p className="flex items-center gap-1 text-xs text-muted"><MapPin size={12} />{g.city}</p>}</div>
                  </div>
                  {g.tagline && <p className="mt-3 text-sm text-muted">{g.tagline}</p>}
                  {g.fromPrice != null && <p className="mt-3 text-sm">Plans from <span className="font-semibold">{g.currency}{g.fromPrice.toLocaleString('en-IN')}</span></p>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
