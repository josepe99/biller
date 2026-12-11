"use client"

import {
  createContext,
  useContext,
  useState,
  useEffect,
  Dispatch,
  SetStateAction,
  ReactNode
} from 'react';
import { getActiveCashRegisterByUser } from '@/lib/actions/cashRegisterActions';
import { useAuth } from '@/hooks/use-auth';

type CashRegisterContextType = {
  cashRegister: any;
  setCashRegister: Dispatch<SetStateAction<any>>;
  checkout?: any;
  /** True once the active cash register lookup finished (found or not). */
  cashRegisterLoaded?: boolean;
};

const CashRegisterContext = createContext<CashRegisterContextType>({
  cashRegister: null,
  setCashRegister: () => { },
  checkout: null,
  cashRegisterLoaded: false,
});


export function CashRegisterProvider({ children }: { children: ReactNode }) {
  const [cashRegister, setCashRegister] = useState<any>(null);
  const { user } = useAuth();

  // Nuevo estado para checkout
  const [checkout, setCheckout] = useState<any>(null);
  const [cashRegisterLoaded, setCashRegisterLoaded] = useState(false);

  useEffect(() => {
    const fetchActiveCash = async () => {
      if (!user?.id) return;
      try {
        const active = await getActiveCashRegisterByUser(user.id);
        setCashRegister(active);
        setCheckout(active?.checkout || null);
      } catch {
        setCashRegister(null);
        setCheckout(null);
      } finally {
        setCashRegisterLoaded(true);
      }
    };
    fetchActiveCash();
  }, [user?.id]);

  return (
    <CashRegisterContext.Provider value={{ cashRegister, setCashRegister, checkout, cashRegisterLoaded }}>
      {children}
    </CashRegisterContext.Provider>
  );
}

export function useCashRegister() {
  return useContext(CashRegisterContext);
}
