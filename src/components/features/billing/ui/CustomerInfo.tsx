import CustomerForm from '@/components/features/admin/customer-form';
import { usePosApi } from '@biller/pos-core/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog';

interface CustomerInfoProps {
  customerRuc: string;
  customerInfo: any;
  handleCustomerRucChange: (ruc: string) => void;
}

interface Suggestion {
  id: string;
  name: string;
  ruc: string | null;
  phone: string | null;
}

const SUGGEST_DEBOUNCE_MS = 300;
const SUGGEST_MIN_CHARS = 2;

/** The loaded customer: big name + RUC, with Cambiar / Quitar (omit the handlers for a read-only view). */
export function SelectedCustomer({
  name,
  ruc,
  phone,
  onChange,
  onRemove,
}: {
  name: string;
  ruc?: string | null;
  phone?: string | null;
  onChange?: () => void;
  onRemove?: () => void;
}) {
  return (
    <div className="rounded-lg border bg-muted/30 p-3">
      <p className="text-xs text-muted-foreground">Cliente</p>
      <p className="break-words text-xl font-semibold leading-tight">{name}</p>
      {ruc && (
        <p className="mt-0.5 text-lg font-medium tabular-nums text-green-600 dark:text-green-400">
          RUC: {ruc}
        </p>
      )}
      {phone && <p className="mt-0.5 text-xs text-muted-foreground">Tel: {phone}</p>}
      {(onChange || onRemove) && (
        <div className="mt-2 flex gap-2">
          {onChange && (
            <Button type="button" variant="outline" size="sm" className="h-8" onClick={onChange}>
              Cambiar
            </Button>
          )}
          {onRemove && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 text-red-600 hover:text-red-700 dark:text-red-400"
              onClick={onRemove}
            >
              Quitar
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export function CustomerInfo({ customerRuc, customerInfo, handleCustomerRucChange }: CustomerInfoProps) {
  const api = usePosApi();
  const [isCreateOpen, setIsCreateOpen] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const focusAfterClear = React.useRef(false);

  // --- Autocomplete (debounced) ---
  const [suggestions, setSuggestions] = React.useState<Suggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(-1);
  const [loadingSuggestions, setLoadingSuggestions] = React.useState(false);
  const requestId = React.useRef(0);
  // A customer was just picked: don't re-open the list for the RUC we just filled in.
  const skipNextSearch = React.useRef(false);

  React.useEffect(() => {
    const term = customerRuc.trim();
    if (skipNextSearch.current) {
      skipNextSearch.current = false;
      return;
    }
    if (term.length < SUGGEST_MIN_CHARS) {
      setSuggestions([]);
      setLoadingSuggestions(false);
      return;
    }

    setLoadingSuggestions(true);
    const current = ++requestId.current;
    const timer = setTimeout(async () => {
      const results = (await api.catalog.suggestCustomers(term)) as Suggestion[];
      if (current !== requestId.current) return; // a newer search superseded this one
      setSuggestions(results);
      setActiveIndex(-1);
      setLoadingSuggestions(false);
    }, SUGGEST_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [customerRuc]);

  // After "Cambiar" the search input appears again: focus it.
  React.useEffect(() => {
    if (!customerInfo && focusAfterClear.current) {
      focusAfterClear.current = false;
      inputRef.current?.focus();
    }
  }, [customerInfo]);

  const selectSuggestion = (s: Suggestion) => {
    if (!s.ruc) return;
    skipNextSearch.current = true;
    setShowSuggestions(false);
    setSuggestions([]);
    handleCustomerRucChange(s.ruc);
  };

  const clearCustomer = (focus: boolean) => {
    focusAfterClear.current = focus;
    skipNextSearch.current = true;
    setSuggestions([]);
    setShowSuggestions(false);
    handleCustomerRucChange('');
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showSuggestions || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex(i => (i + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(i => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0) {
      e.preventDefault();
      selectSuggestion(suggestions[activeIndex]);
    } else if (e.key === 'Escape') {
      setShowSuggestions(false);
    }
  };

  // Customer loaded: no search input, just the customer with Cambiar / Quitar.
  if (customerInfo) {
    return (
      <SelectedCustomer
        name={customerInfo.name}
        ruc={customerInfo.ruc}
        phone={customerInfo.phone}
        onChange={() => clearCustomer(true)}
        onRemove={() => clearCustomer(false)}
      />
    );
  }

  const listVisible = showSuggestions && customerRuc.trim().length >= SUGGEST_MIN_CHARS && suggestions.length > 0;

  return (
    <div>
      <div className="space-y-2">
        <div>
          <label className="text-xs text-muted-foreground">Cliente · RUC (opcional)</label>
          <div className="mt-1 flex items-center gap-2">
            <div className="relative flex-1">
              <Input
                ref={inputRef}
                placeholder="Ej: 80012345-1 o nombre"
                value={customerRuc}
                onChange={e => {
                  handleCustomerRucChange(e.target.value);
                  setShowSuggestions(true);
                }}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => setShowSuggestions(false)}
                onKeyDown={onKeyDown}
                autoComplete="off"
                role="combobox"
                aria-expanded={listVisible}
                aria-autocomplete="list"
                className="text-sm w-full"
              />
              {listVisible && (
                <ul
                  role="listbox"
                  // mousedown (not click) + preventDefault keeps the input focused so onBlur doesn't close the list first
                  onMouseDown={e => e.preventDefault()}
                  className="absolute left-0 right-0 top-full z-50 mt-1 max-h-60 overflow-auto rounded-md border bg-popover text-popover-foreground shadow-md"
                >
                  {suggestions.map((s, idx) => (
                    <li
                      key={s.id}
                      role="option"
                      aria-selected={idx === activeIndex}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => selectSuggestion(s)}
                      className={`cursor-pointer px-3 py-2 text-sm ${
                        idx === activeIndex ? 'bg-accent text-accent-foreground' : ''
                      }`}
                    >
                      <p className="font-medium truncate">{s.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {s.ruc ? `RUC: ${s.ruc}` : 'Sin RUC'}
                        {s.phone ? ` · ${s.phone}` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              {loadingSuggestions && customerRuc.trim().length >= SUGGEST_MIN_CHARS && (
                <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                  ...
                </span>
              )}
            </div>
            <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
              <DialogTrigger asChild>
                <Button type="button" className="h-9 w-9 flex items-center justify-center">+</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Agregar Cliente</DialogTitle>
                </DialogHeader>
                {/* The RUC typed in billing is carried over; the form autocompletes the rest. */}
                <CustomerForm
                  initialRuc={customerRuc}
                  onSuccess={(created) => {
                    setIsCreateOpen(false);
                    if (created?.ruc) {
                      skipNextSearch.current = true;
                      handleCustomerRucChange(created.ruc);
                    }
                  }}
                />
              </DialogContent>
            </Dialog>
          </div>
        </div>
        {customerRuc && customerRuc.length >= 8 && suggestions.length === 0 && !loadingSuggestions && (
          <div className="text-xs text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/10 p-2 rounded">
            Cliente no encontrado. La factura se emitirá sin datos del cliente.
          </div>
        )}
      </div>
    </div>
  );
}
