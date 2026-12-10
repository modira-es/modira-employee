import { useEffect } from "react";
import { useLocation } from "wouter";

import EmployeeRoute from "@/components/EmployeeRoute";
import MaintenanceArea from "../maintenance/MaintenanceArea";
import ServiceCoverage from "../service-coverage/ServiceCoverage";
import ServiceCoverageDetail from "../service-coverage/ServiceCoverageDetail";
import CompanyServiceFile from "./CompanyServiceFile";
import ServiceCatalog from "./ServiceCatalog";
import ServiceSummary from "./ServiceSummary";
import { ServiceNav, useServiceAccess } from "./ServiceShared";
import { SERVICE_BASE } from "./serviceModel";

/** Cualquiera de los permisos que abrían Mantenimiento o Mantenimientos y garantías. */
export const SERVICE_ACCESS = { permissions: ["maintenance.read", "service_coverage.read"] };

function SectionNav() {
  const access = useServiceAccess();
  return <ServiceNav access={access} />;
}

/**
 * Sección «Servicio: mantenimiento, hosting y garantía» (/employee/service/*).
 * Cada vista conserva el permiso que exigía su pantalla de origen.
 */
export default function ServiceArea() {
  const [location] = useLocation();
  const rest = location.slice(SERVICE_BASE.length).replace(/^\/+/, "").replace(/\/+$/, "");
  const [section, a, b] = rest.split("/");

  if (section === "care") {
    // care, care/contract/:id, care/proposal/:id → Care (antes /employee/maintenance)
    return (
      <EmployeeRoute requiredPermission="maintenance.read">
        <MaintenanceArea basePath={`${SERVICE_BASE}/care`} nav={a ? undefined : <SectionNav />} />
      </EmployeeRoute>
    );
  }
  if (section === "coverage") {
    return (
      <EmployeeRoute requiredPermission="service_coverage.read">
        {a ? <ServiceCoverageDetail key={a} id={a} basePath={`${SERVICE_BASE}/coverage`} /> : <ServiceCoverage basePath={`${SERVICE_BASE}/coverage`} nav={<SectionNav />} />}
      </EmployeeRoute>
    );
  }
  if (section === "catalog") {
    return (
      <EmployeeRoute requiredRole="direction">
        <ServiceCatalog />
      </EmployeeRoute>
    );
  }
  if (section === "company" && a && !b) {
    return (
      <EmployeeRoute requiredAnyOf={SERVICE_ACCESS}>
        <CompanyServiceFile key={a} companyId={a} />
      </EmployeeRoute>
    );
  }
  return (
    <EmployeeRoute requiredAnyOf={SERVICE_ACCESS}>
      <ServiceSummary />
    </EmployeeRoute>
  );
}

/**
 * Redirección de una ruta antigua: conserva el :id, la consulta (?…) y el ancla.
 * Usa replace para que «Atrás» no vuelva a la ruta antigua.
 */
export function LegacyRedirect({ to }: { to: string }) {
  const [, navigate] = useLocation();
  useEffect(() => {
    const search = typeof window !== "undefined" ? window.location.search : "";
    const hash = typeof window !== "undefined" ? window.location.hash : "";
    const joined = search ? (to.includes("?") ? `${to}&${search.slice(1)}` : `${to}${search}`) : to;
    navigate(`${joined}${hash}`, { replace: true });
  }, [navigate, to]);
  return null;
}
