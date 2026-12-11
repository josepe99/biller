'use client';

import { useCallback, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface SaleNavigationProps {
  /** Link to the previous (older) invoice in the current review filter. */
  beforeLink?: string;
  /** Link to the next (newer) invoice in the current review filter. */
  nextLink?: string | null;
  previousSaleNumber?: string | null;
  nextSaleNumber?: string | null;
  className?: string;
}

/** Compact Anterior / Siguiente pair. Also owns the ← / → keyboard shortcuts (mount it once per page). */
export function SaleNavigation({
  beforeLink,
  nextLink,
  previousSaleNumber,
  nextSaleNumber,
  className = '',
}: SaleNavigationProps) {
  const router = useRouter();

  // ← / → move between invoices (ignored while typing or when a dialog is open)
  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (document.querySelector('[role="dialog"]')) return;
      const href = e.key === 'ArrowLeft' ? beforeLink : nextLink;
      if (href) router.push(href);
    },
    [beforeLink, nextLink, router]
  );

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onKeyDown]);

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      {beforeLink ? (
        <Button asChild variant="outline" size="sm" className="h-9">
          <Link href={beforeLink} prefetch={false} title="Factura anterior (←)">
            <ArrowLeft className="mr-1 h-4 w-4" /> Anterior
            {previousSaleNumber && (
              <span className="ml-2 hidden font-mono text-xs text-muted-foreground md:inline">{previousSaleNumber}</span>
            )}
          </Link>
        </Button>
      ) : (
        <Button variant="outline" size="sm" className="h-9" disabled>
          <ArrowLeft className="mr-1 h-4 w-4" /> Anterior
        </Button>
      )}
      {nextLink ? (
        <Button asChild variant="outline" size="sm" className="h-9">
          <Link href={nextLink} prefetch={false} title="Factura siguiente (→)">
            {nextSaleNumber && (
              <span className="mr-2 hidden font-mono text-xs text-muted-foreground md:inline">{nextSaleNumber}</span>
            )}
            Siguiente <ArrowRight className="ml-1 h-4 w-4" />
          </Link>
        </Button>
      ) : (
        <Button variant="outline" size="sm" className="h-9" disabled>
          Siguiente <ArrowRight className="ml-1 h-4 w-4" />
        </Button>
      )}
    </div>
  );
}
