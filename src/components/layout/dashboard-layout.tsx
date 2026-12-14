"use client";

import { openCheckout, closeCheckout } from "@/lib/actions/cashRegisterActions";
import { useCashRegister } from "@/components/checkout/CashRegisterContext";
import { getSettingsByNameAction } from "@/lib/actions/settingActions";
import { SessionValidator } from "@/components/auth/session-validator";
import { InactivityWatcher } from "@/components/auth/inactivity-watcher";
import { getLowStockCountAction } from "@/lib/actions/productActions";
import { LayoutDashboard, ShoppingCart, Package, Users, Wallet, History, Lock, Unlock } from "lucide-react";
import { useState, useEffect, useMemo, useCallback } from "react";
import { LogoutButton } from "@/components/auth/logout-button";
import CloseCashRegisterModal from "./CloseCashRegisterModal";
import OpenCashRegisterModal from "./OpenCashRegisterModal";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Clock } from "@/components/ui/clock";
import { usePathname } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/hooks/use-toast";
import { LOGO } from "@/settings";
import Image from "next/image";
import Link from "next/link";

interface DashboardLayoutProps {
  children: React.ReactNode;
  /** Permissions resolved on the server, used until the client auth context hydrates */
  initialPermissions?: string[];
}

export default function DashboardLayout({ children, initialPermissions }: DashboardLayoutProps) {
  const pathname = usePathname();
  const { permissions: authPermissions } = useAuth();
  const permissions = authPermissions.length > 0 ? authPermissions : initialPermissions ?? [];

  const [lowStockCount, setLowStockCount] = useState(0);
  const { user } = useAuth();
  const [isOpenModal, setIsOpenModal] = useState(false);
  const [loadingOpen, setLoadingOpen] = useState(false);
  const { cashRegister, setCashRegister } = useCashRegister();
  const [isCloseModal, setIsCloseModal] = useState(false);
  const [businessSetting, setBusinessSetting] = useState<any>(null);
  const [businessSettingLoaded, setBusinessSettingLoaded] = useState(false);

  /*
   * OPTIMIZACIÓN DE CONFIGURACIÓN DEL NEGOCIO
   * - Usa localStorage para cachear la configuración y evitar cargas repetidas
   * - Carga la configuración solo una vez por sesión
   * - Muestra inmediatamente datos cacheados para mejorar UX
   * - Reduce llamadas innecesarias a la API
   */

  // Cargar configuración desde localStorage al inicializar
  const cachedBusinessSetting = useMemo(() => {
    if (typeof window !== "undefined") {
      const cached = localStorage.getItem("business_setting");
      return cached ? JSON.parse(cached) : null;
    }
    return null;
  }, []);

  // Función para cargar configuración solo una vez
  const loadBusinessSetting = useCallback(async () => {
    if (!businessSettingLoaded) {
      try {
        const setting = await getSettingsByNameAction("business_setting");
        if (setting) {
          setBusinessSetting(setting);
          localStorage.setItem("business_setting", JSON.stringify(setting));
        }
      } catch (error) {
        console.error("Error loading business setting:", error);
      } finally {
        setBusinessSettingLoaded(true);
      }
    }
  }, [businessSettingLoaded]);

  // The settings page announces when the business data changes: re-read the cache (name/logo update live)
  useEffect(() => {
    const onUpdated = () => {
      try {
        const cached = localStorage.getItem("business_setting");
        if (cached) setBusinessSetting(JSON.parse(cached));
      } catch {
        /* ignore corrupt cache */
      }
    };
    window.addEventListener("business-setting-updated", onUpdated);
    return () => window.removeEventListener("business-setting-updated", onUpdated);
  }, []);

  // Usar configuración cacheada inmediatamente si existe
  useEffect(() => {
    if (cachedBusinessSetting && !businessSetting) {
      setBusinessSetting(cachedBusinessSetting);
    }
  }, [cachedBusinessSetting, businessSetting]);

  useEffect(() => {
    const fetchData = async () => {
      // Cargar conteo de stock bajo siempre
      const lowStockCount = await getLowStockCountAction();
      setLowStockCount(lowStockCount);

      // Cargar configuración solo si no está cargada
      if (!businessSetting && !businessSettingLoaded) {
        await loadBusinessSetting();
      }
    };

    fetchData();
  }, [businessSetting, businessSettingLoaded, loadBusinessSetting]);

  // Usar useMemo para optimizar los valores que se muestran
  // Until the business data is known (cache or server) show skeletons, not "Biller" / default logo
  const businessReady = !!businessSetting || businessSettingLoaded;
  const { cashRegisterLoaded } = useCashRegister();

  const { businessLogo, businessName } = useMemo(
    () => ({
      businessLogo: businessSetting?.values?.logo || LOGO,
      businessName: businessSetting?.values?.name
        ? businessSetting.values.name
        : "Biller",
    }),
    [businessSetting]
  );

  const getActiveModule = () => {
    if (pathname.includes("/admin")) return "admin";
    if (pathname.startsWith("/history")) return "history";
    if (pathname.includes("/stock")) return "inventory";
    if (pathname.includes("/cash-registers")) return "cash-registers";
    if (pathname.includes("/customers")) return "customers";
    return "billing";
  };

  const activeModule = getActiveModule();

  // Handler para apertura de caja
  const handleSubmit = async ({
    initialCash,
    openingNotes,
    checkoutId,
  }: {
    initialCash: number;
    openingNotes?: string;
    checkoutId: string;
  }) => {
    setLoadingOpen(true);
    try {
      if (!user) throw new Error("Usuario no autenticado");
      const params = {
        checkoutId,
        openedById: user.id,
        initialCash,
        openingNotes,
        openedAt: new Date(),
      };
      const result = await openCheckout(params);
      setCashRegister(result);
      setIsOpenModal(false);
      toast({ title: "Caja abierta", description: "Ya puedes registrar ventas." });
    } catch (e) {
      toast({ variant: "destructive", title: "No se pudo abrir la caja", description: e instanceof Error ? e.message : undefined });
    } finally {
      setLoadingOpen(false);
    }
  };

  // Handler para cerrar caja
  // Handler para cerrar caja usando el modal
  const handleCloseCashRegister = async ({
    finalAmounts,
    closingNotes,
  }: {
    finalAmounts: Record<string, number>;
    closingNotes?: string;
  }) => {
    if (!user || !cashRegister) return;
    setLoadingOpen(true);
    try {
      await closeCheckout({
        id: cashRegister.id,
        closedById: user.id,
        finalAmounts,
        closingNotes: closingNotes || undefined,
        closedAt: new Date(),
      });
      setCashRegister(null);
      setIsCloseModal(false);
      toast({ title: "Caja cerrada" });
    } catch (e) {
      toast({ variant: "destructive", title: "No se pudo cerrar la caja", description: e instanceof Error ? e.message : undefined });
    } finally {
      setLoadingOpen(false);
    }
  };

  const navItems = [
    { href: "/", module: "billing", label: "Facturar", Icon: ShoppingCart, badge: 0 },
    { href: "/history", module: "history", label: "Historial", Icon: History, badge: 0 },
    { href: "/customers", module: "customers", label: "Clientes", Icon: Users, badge: 0 },
    ...(permissions.includes("inventory:manage")
      ? [{ href: "/stock", module: "inventory", label: "Stock", Icon: Package, badge: lowStockCount }]
      : []),
    ...(permissions.includes("cashRegister:manage")
      ? [{ href: "/cash-registers", module: "cash-registers", label: "Cierres", Icon: Wallet, badge: 0 }]
      : []),
    { href: "/admin", module: "admin", label: "Admin", Icon: LayoutDashboard, badge: 0 },
  ];

  return (
    <>
      <SessionValidator />
      <InactivityWatcher />
      <div className="flex h-dvh flex-col bg-gray-50 dark:bg-background md:flex-row">
        {/* Sidebar (left on md+, bottom bar on mobile) */}
        <aside className="order-last flex h-16 w-full shrink-0 flex-row items-center justify-around border-t bg-white dark:bg-card shadow-md md:order-first md:h-auto md:w-20 md:flex-col md:justify-start md:space-y-6 md:border-r md:border-t-0 md:py-6">
          <div className="hidden md:mb-6 md:block">
            <Link href="/" aria-label="Ir al inicio" title="Ir al inicio">
              <Image src={LOGO} alt="Biller Logo" width={40} height={40} />
            </Link>
          </div>
          <nav className="flex w-full flex-row items-center justify-around md:w-auto md:flex-col md:space-y-4">
            {navItems.map(({ href, module, label, Icon, badge }) => (
              <Link key={href} href={href}>
                <Button
                  variant="ghost"
                  size="icon"
                  className={`relative h-14 w-14 rounded-xl flex flex-col items-center justify-center text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-muted ${
                    activeModule === module ? "bg-orange-100 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300" : ""
                  }`}
                >
                  <Icon className="h-6 w-6" />
                  <span className="text-xs mt-1">{label}</span>
                  {badge ? (
                    <Badge
                      variant="destructive"
                      className="absolute -top-1 -right-1 h-5 w-5 flex items-center justify-center rounded-full text-xs"
                    >
                      {badge}
                    </Badge>
                  ) : null}
                </Button>
              </Link>
            ))}
          </nav>
        </aside>

        {/* Main Content Area */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* Top Bar */}
          <header className="flex min-h-14 items-center justify-between gap-2 border-b bg-white dark:bg-card px-3 py-2 shadow-sm md:min-h-16 md:gap-4 md:px-6">
            <div className="flex min-w-0 flex-1 items-center gap-2 md:gap-3">
              {businessReady ? (
                <>
                  <Image
                    src={businessLogo}
                    alt="POS Icon"
                    width={25}
                    height={25}
                    className="shrink-0"
                    priority
                  />
                  <h1 className="truncate text-base font-semibold text-orange-500 md:text-xl" title={businessName}>
                    {businessName}
                  </h1>
                </>
              ) : (
                <>
                  <Skeleton className="h-[25px] w-[25px] shrink-0 rounded-full" />
                  <Skeleton className="h-6 w-40 md:h-7 md:w-56" />
                </>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5 text-gray-600 dark:text-gray-400 sm:gap-2 md:gap-4">
              {/* Only the action: its colour already says the state (orange = open it, red = close it) */}
              {!cashRegisterLoaded ? (
                <Skeleton className="h-9 w-9 sm:w-28" />
              ) : !cashRegister ? (
                <>
                  <Button
                    className="bg-orange-500 px-2.5 text-white hover:bg-orange-600 sm:px-3"
                    size="sm"
                    aria-label="Abrir caja"
                    tooltip="Abrir caja"
                    onClick={() => setIsOpenModal(true)}
                  >
                    <Unlock />
                    <span className="hidden sm:inline">Abrir caja</span>
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    className="bg-red-500 px-2.5 text-white hover:bg-red-600 sm:px-3"
                    size="sm"
                    aria-label="Cerrar caja"
                    tooltip="Cerrar caja"
                    onClick={() => setIsCloseModal(true)}
                  >
                    <Lock />
                    <span className="hidden sm:inline">Cerrar caja</span>
                  </Button>
                  <CloseCashRegisterModal
                    open={isCloseModal}
                    onOpenChange={setIsCloseModal}
                    loading={loadingOpen}
                    onSubmit={handleCloseCashRegister}
                  />
                </>
              )}
              <OpenCashRegisterModal
                open={isOpenModal}
                onOpenChange={setIsOpenModal}
                loading={loadingOpen}
                onSubmit={handleSubmit}
              />
              <div className="hidden lg:block">
                <Clock showDate={true} />
              </div>
              <LogoutButton
                variant="outline"
                size="sm"
                tooltip="Cerrar sesión"
                className="border-orange-200 px-2.5 text-orange-600 hover:bg-orange-50 dark:border-orange-500/40 dark:text-orange-400 dark:hover:bg-orange-500/10 sm:px-3"
              >
                <span className="hidden sm:inline">Cerrar Sesión</span>
              </LogoutButton>
            </div>
          </header>

          {/* Module Content */}
          <main className="relative min-h-0 flex-1 overflow-auto">{children}</main>
        </div>
      </div>
    </>
  );
}
