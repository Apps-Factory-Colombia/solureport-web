"use client";

import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { AdminHeader } from "@/components/layout/admin-header";
import { AdminPageLoader } from "@/components/layout/admin-page-loader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Search,
  CheckCircle2,
  Clock,
  XCircle,
  Eye,
  Wrench,
  Route,
  ClipboardCheck,
  ShieldCheck,
  DollarSign,
  ImageIcon,
  MapPin,
  PenLine,
  FileText,
  Package,
  Users,
  Save,
  RotateCcw,
  Trash2,
  Loader2,
  Upload,
} from "lucide-react";
import { ActivityReport, User, Client, WorkGroup } from "@/lib/types";
import {
  deleteReporteActividadAdmin,
  getReportesActividad,
  uploadActividadGrupalEvidenciaAdmin,
  updateActividadGrupalBaseAdmin,
  updateCostoActividadAdmin,
  updateCostoClienteVisitaAdmin,
  updateEstadoAprobacion,
} from "@/lib/data/services/reportes-actividad";
import { getUsuarios } from "@/lib/data/services/usuarios";
import { getClientes } from "@/lib/data/services/clientes";
import { getContratos } from "@/lib/data/services/contratos";
import { getGrupos } from "@/lib/data/services/grupos";
import { getConfiguracion, updateConfiguracion } from "@/lib/data/services/configuracion";
import { createNotificacion } from "@/lib/data/services/notificaciones";
import { getPeriodos } from "@/lib/data/services/liquidacion";
import { cn } from "@/lib/utils";
import { generateReportePDF } from "@/lib/utils/pdf-generator";
import { filterPreventiveMirrorReports, pickGroupLeadReport } from "@/lib/utils/report-filters";
import { buildReportMultilineText, formatClientDoorBreakdown, getDisplayReportObservations, getReportServiceDetail } from "@/lib/utils/report-content";
import { CompanySettings, LiquidationPeriod, MaintenanceContract } from "@/lib/types";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";

const DEFAULT_NOTIFICATION_BCC = "solucionesyautomatizaciones@hotmail.com";
const ALL_PERIODS_VALUE = "__todos_los_periodos__";

function getLatestPeriodId(periods: LiquidationPeriod[]) {
  return [...periods]
    .sort((left, right) => right.fechaFin.localeCompare(left.fechaFin) || right.fechaInicio.localeCompare(left.fechaInicio))[0]?.id
    || ALL_PERIODS_VALUE;
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    minimumFractionDigits: 0,
  }).format(value);
}

function formatCurrencyDelta(value: number) {
  if (value === 0) return formatCurrency(0);
  const formatted = formatCurrency(Math.abs(value));
  return value > 0 ? `+${formatted}` : `-${formatted}`;
}

function formatRoundedPercentage(value: number) {
  return `${Math.round(value)}%`;
}

function parseClientCostInput(value: string): number {
  if (!value.trim()) return 0;

  const parsed = Number(value);
  if (Number.isNaN(parsed) || parsed < 0) {
    throw new Error("El costo cliente debe ser un número igual o mayor a cero.");
  }

  return parsed;
}

function getMaintenanceContractForReport(report: ActivityReport, contracts: MaintenanceContract[]) {
  if (report.tipo !== "mantenimiento_preventivo" || !report.clienteId) return undefined;

  const reportYear = report.fecha ? new Date(`${report.fecha}T00:00:00`).getFullYear() : undefined;
  const candidates = contracts.filter((contract) => (
    contract.clienteId === report.clienteId
    && (reportYear == null || contract.anio === reportYear)
  ));

  return candidates
    .sort((left, right) => {
      const leftMatchesDate = left.mantenimientosRealizados.some((maintenance) => maintenance.fechaProgramada === report.fecha);
      const rightMatchesDate = right.mantenimientosRealizados.some((maintenance) => maintenance.fechaProgramada === report.fecha);
      if (leftMatchesDate !== rightMatchesDate) return leftMatchesDate ? -1 : 1;
      if (left.estado !== right.estado) return left.estado === "activo" ? -1 : 1;
      return right.fechaCreacion.localeCompare(left.fechaCreacion);
    })[0];
}

function getMaintenanceClientPricing(
  report: ActivityReport,
  client: Client | null | undefined,
  contracts: MaintenanceContract[]
) {
  const contract = getMaintenanceContractForReport(report, contracts);
  const maintenance = contract?.mantenimientosRealizados.find((item) => item.fechaProgramada === report.fecha);
  const puertasPeatonales = contract?.puertasPeatonales ?? client?.puertasPeatonales ?? 0;
  const puertasVehiculares = contract?.puertasVehiculares ?? client?.puertasVehiculares ?? 0;
  const valorPuertaPeatonal = contract?.valorPuertaPeatonal ?? 0;
  const valorPuertaVehicular = contract?.valorPuertaVehicular ?? 0;
  const subtotalPeatonales = puertasPeatonales * valorPuertaPeatonal;
  const subtotalVehiculares = puertasVehiculares * valorPuertaVehicular;
  const totalPorPuertas = subtotalPeatonales + subtotalVehiculares;
  const total = maintenance && maintenance.valorRecaudado > 0
    ? maintenance.valorRecaudado
    : contract?.costoPorMantenimiento || totalPorPuertas;
  const cantidadMantenimientos = contract?.cantidadMantenimientos || 0;
  const totalAnual = contract?.costoTotalAnual
    || ((contract?.costoPorMantenimiento || totalPorPuertas) * cantidadMantenimientos);

  return {
    contract,
    maintenance,
    puertasPeatonales,
    puertasVehiculares,
    valorPuertaPeatonal,
    valorPuertaVehicular,
    subtotalPeatonales,
    subtotalVehiculares,
    totalPorPuertas,
    total,
    cantidadMantenimientos,
    totalAnual,
  };
}

function formatPeriodLabel(period?: LiquidationPeriod) {
  if (!period) return "Sin período";
  return `${period.fechaInicio} al ${period.fechaFin}`;
}

function normalizeSearchValue(value?: string | null) {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function getGroupActivityUiIdentity(report: ActivityReport) {
  const composedActivityId = report.id.includes(":") ? report.id.split(":")[0] : undefined;
  const activityId = report.registroActividadId || report.codigoRegistro || composedActivityId || report.id;
  return [
    "group-ui-id",
    activityId,
  ].join("|");
}

function dedupeGroupActivityRowsForUi(reports: ActivityReport[]) {
  const reportsById = new Map<string, ActivityReport>();
  reports.forEach((report) => reportsById.set(report.id, report));
  return Array.from(reportsById.values());
}

function isGroupActivity(report: ActivityReport) {
  return report.tipo === "actividad_grupal";
}

function isSharedVisit(report: ActivityReport) {
  const participationPercentage = Number(report.porcentajeParticipacion ?? 0) || 0;
  return (report.tipo === "visita_tecnica"
    || report.tipo === "mantenimiento_preventivo")
    && participationPercentage > 0
    && participationPercentage < 100;
}

function getSharedVisitUiIdentity(report: ActivityReport) {
  // Participant rows from the same technical visit share this identifier.
  // Keep it in the grouping key so two different visits with similar text on
  // the same day are never normalized as one shared activity.
  const stableVisitIdentity = report.visitaTecnicaId || report.codigoRegistro || report.id;

  return [
    stableVisitIdentity,
    report.fecha,
    report.grupoId || "sin-grupo",
    report.clienteId || "sin-cliente",
    report.tipoVisita || "sin-tipo",
    normalizeSearchValue(report.descripcion),
  ].join("|");
}

function shouldNormalizeSharedVisitCluster(reports: ActivityReport[]) {
  if (reports.length < 2) return false;
  if (reports.some((report) => report.tipo !== "visita_tecnica")) return false;
  if (reports.some((report) => isSharedVisit(report))) return false;
  return new Set(reports.map((report) => report.tecnicoId)).size > 1;
}

function normalizeSharedVisitRowsForUi(reports: ActivityReport[]) {
  const visitGroups = new Map<string, ActivityReport[]>();

  reports.forEach((report) => {
    if (report.tipo !== "visita_tecnica") return;
    const key = getSharedVisitUiIdentity(report);
    const current = visitGroups.get(key) || [];
    current.push(report);
    visitGroups.set(key, current);
  });

  const normalizedById = new Map<string, ActivityReport>();

  visitGroups.forEach((groupedVisits) => {
    if (!shouldNormalizeSharedVisitCluster(groupedVisits)) return;

    const canonicalVisit = [...groupedVisits].sort((a, b) => {
      const aHasCode = !!a.codigoRegistro;
      const bHasCode = !!b.codigoRegistro;
      if (aHasCode !== bHasCode) return aHasCode ? -1 : 1;

      const creationCompare = (b.fechaCreacion || "").localeCompare(a.fechaCreacion || "");
      if (creationCompare !== 0) return creationCompare;

      return b.id.localeCompare(a.id);
    })[0];

    const participantCount = groupedVisits.length;
    const sharedRegistrationCode = canonicalVisit.codigoRegistro || groupedVisits.map((visit) => visit.codigoRegistro).find(Boolean);
    const sharedBaseValue = Number(
      canonicalVisit.valorActividadBaseGlobal
      ?? canonicalVisit.costoActividadDefault
      ?? canonicalVisit.costoActividad
      ?? 0
    ) || 0;
    const sharedAppliedValue = Number(
      canonicalVisit.valorActividadAplicadoGlobal
      ?? canonicalVisit.costoActividad
      ?? sharedBaseValue
      ?? 0
    ) || 0;
    const weightedParticipantValues = groupedVisits.map((visit) => Number(visit.costoActividad ?? 0) || 0);
    const uniqueWeightedValues = new Set(weightedParticipantValues.map((value) => value.toFixed(2)));
    const weightTotal = weightedParticipantValues.reduce((sum, value) => sum + value, 0);
    const shouldUseWeights = weightTotal > 0 && uniqueWeightedValues.size > 1;

    groupedVisits.forEach((visit, index) => {
      const rawPercentage = shouldUseWeights
        ? (weightedParticipantValues[index] / weightTotal) * 100
        : 100 / participantCount;
      const percentage = Number((index === participantCount - 1
        ? 100 - groupedVisits.slice(0, index).reduce((sum, _, currentIndex) => {
          const currentRawPercentage = shouldUseWeights
            ? (weightedParticipantValues[currentIndex] / weightTotal) * 100
            : 100 / participantCount;
          return sum + Number(currentRawPercentage.toFixed(2));
        }, 0)
        : rawPercentage).toFixed(2));

      normalizedById.set(visit.id, {
        ...visit,
        codigoRegistro: sharedRegistrationCode || visit.codigoRegistro,
        porcentajeParticipacion: percentage,
        costoActividadDefault: Number(((sharedBaseValue * percentage) / 100).toFixed(2)),
        costoActividad: Number(((sharedAppliedValue * percentage) / 100).toFixed(2)),
        valorActividadBaseGlobal: sharedBaseValue,
        valorActividadAplicadoGlobal: sharedAppliedValue,
      });
    });
  });

  return reports.map((report) => normalizedById.get(report.id) || report);
}

function usesSharedBasePricing(report: ActivityReport) {
  return isGroupActivity(report)
    || isSharedVisit(report)
    || report.tipo === "mantenimiento_preventivo";
}

function getGroupActivityIdentity(report: ActivityReport) {
  if (!isGroupActivity(report)) return report.id;
  const composedActivityId = report.id.includes(":") ? report.id.split(":")[0] : report.id;
  return `group:${report.registroActividadId || report.codigoRegistro || composedActivityId}`;
}

function getReportRegistrationCode(report: ActivityReport) {
  return report.codigoRegistro || report.registroActividadId || report.id;
}

function getVisualActivityIdentity(report: ActivityReport) {
  if (isGroupActivity(report)) {
    return getGroupActivityUiIdentity(report);
  }

  if (report.tipo === "mantenimiento_preventivo") {
    if (report.mantenimientoId) {
      return `shared-maintenance-visual:${report.mantenimientoId}`;
    }

    if (report.codigoRegistro) {
      return `shared-maintenance-visual:${report.codigoRegistro}`;
    }

    return [
      "shared-maintenance-visual",
      report.periodoId || "sin-periodo",
      report.grupoId,
      report.clienteId || "sin-cliente",
      normalizeSearchValue(report.descripcion),
      normalizeSearchValue(report.especificacion),
    ].join("|");
  }

  if (isSharedVisit(report)) {
    if (report.visitaTecnicaId) {
      return `shared-visit-visual:${report.visitaTecnicaId}`;
    }

    if (report.codigoRegistro) {
      return `shared-visit-visual:${report.codigoRegistro}`;
    }

    return [
      "shared-visit-visual",
      report.visitaTecnicaId || "sin-visita",
      report.fecha,
      report.periodoId || "sin-periodo",
      report.grupoId,
      report.clienteId || "sin-cliente",
      normalizeSearchValue(report.descripcion),
    ].join("|");
  }

  return report.id;
}

function getSharedPricingIdentity(report: ActivityReport) {
  if (isGroupActivity(report)) {
    return getGroupActivityIdentity(report);
  }

  if (report.tipo === "mantenimiento_preventivo") {
    if (report.mantenimientoId) {
      return `shared-maintenance:${report.mantenimientoId}`;
    }

    if (report.codigoRegistro) {
      return `shared-maintenance:${report.codigoRegistro}`;
    }

    return [
      "shared-maintenance",
      report.periodoId || "sin-periodo",
      report.grupoId,
      report.clienteId || "sin-cliente",
      normalizeSearchValue(report.descripcion),
      normalizeSearchValue(report.especificacion),
    ].join("|");
  }

  if (isSharedVisit(report)) {
    if (report.visitaTecnicaId) {
      return `shared-visit:${report.visitaTecnicaId}`;
    }

    if (report.codigoRegistro) {
      return `shared-visit:${report.codigoRegistro}`;
    }

    return [
      "shared-visit",
      report.visitaTecnicaId || "sin-visita",
      report.fecha,
      report.periodoId || "sin-periodo",
      report.grupoId,
      report.clienteId || "sin-cliente",
      normalizeSearchValue(report.descripcion),
    ].join("|");
  }

  return report.id;
}

function getSharedGroupBaseValue(report: ActivityReport) {
  return report.valorActividadAplicadoGlobal ?? report.valorActividadBaseGlobal ?? report.costoActividad;
}

function getSharedGroupReferenceBaseValue(report: ActivityReport) {
  if (isSharedVisit(report)) {
    if ((Number(report.valorActividadBaseGlobal ?? 0) || 0) > 0) {
      return Number(report.valorActividadBaseGlobal ?? 0) || 0;
    }

    const participantDefaultValue = Number(report.costoActividadDefault ?? 0) || 0;
    const percentage = Number(report.porcentajeParticipacion ?? 0) || 0;

    if (participantDefaultValue > 0 && percentage > 0) {
      return Number(((participantDefaultValue * 100) / percentage).toFixed(2));
    }

    return participantDefaultValue;
  }

  return report.valorActividadBaseGlobal ?? getSharedGroupBaseValue(report);
}

function getComparisonReferenceValue(report: ActivityReport, defaultCost: number) {
  return usesSharedBasePricing(report) ? getSharedGroupReferenceBaseValue(report) : defaultCost;
}

function getSuggestedValueForReport(report: ActivityReport) {
  if (usesSharedBasePricing(report)) {
    if (report.valorSugeridoGlobal != null) {
      return report.valorSugeridoGlobal;
    }

    const suggestedParticipantValue = Number(report.valorSugerido ?? 0) || 0;
    const participationPercentage = Number(report.porcentajeParticipacion ?? 0) || 0;

    if (suggestedParticipantValue > 0 && participationPercentage > 0) {
      return Number(((suggestedParticipantValue * 100) / participationPercentage).toFixed(2));
    }

    return report.valorSugerido;
  }

  return report.valorSugerido;
}

function getSuggestedValueForReports(reports: ActivityReport[]) {
  const uniqueReports = Array.from(new Map(reports.map((report) => [report.id, report])).values());
  const participantSuggestedTotal = uniqueReports.reduce((sum, report) => sum + (Number(report.valorSugerido ?? 0) || 0), 0);

  if (uniqueReports.length > 1 && participantSuggestedTotal > 0) {
    return participantSuggestedTotal;
  }

  return uniqueReports[0] ? getSuggestedValueForReport(uniqueReports[0]) : undefined;
}

function getSuggestionReasonForReports(reports: ActivityReport[]) {
  return reports.find((report) => report.motivoSugerenciaValor)?.motivoSugerenciaValor;
}

function getComparisonCurrentValue(report: ActivityReport) {
  const suggestedValue = getSuggestedValueForReport(report);
  if (suggestedValue != null) return suggestedValue;
  return usesSharedBasePricing(report) ? getSharedGroupBaseValue(report) : report.costoActividad;
}

function getComparisonCurrentLabel(report: ActivityReport) {
  return getSuggestedValueForReport(report) != null
    ? (usesSharedBasePricing(report) ? "Base sugerida" : "Valor sugerido")
    : (usesSharedBasePricing(report) ? "Base real aplicada" : "Valor real aplicado");
}

function shouldShowValueChange(report: ActivityReport, referenceValue: number, currentValue: number) {
  if (report.tipo !== "visita_tecnica" && report.tipo !== "actividad_grupal") return false;

  return !!report.valorSugerido || !!report.valorSugeridoGlobal || !!report.motivoSugerenciaValor || !!report.valorModificado || !!report.motivoModificacionValor || referenceValue !== currentValue;
}

function getValueChangeLabel(report: ActivityReport) {
  if (getSuggestedValueForReport(report) != null || report.motivoSugerenciaValor) {
    return report.tipo === "actividad_grupal" ? "Sugerencia enviada para la base de la actividad" : "Sugerencia de valor enviada desde la app";
  }

  return report.tipo === "actividad_grupal" ? "Cambio aplicado en la base de la actividad" : "Cambio aplicado por administración";
}

function getDefaultValueLabel(report: ActivityReport) {
  return report.tipo === "actividad_grupal" ? "Base real registrada" : "Valor real base";
}

function getReasonLabel(report: ActivityReport) {
  if (getSuggestedValueForReport(report) != null || report.motivoSugerenciaValor) {
    return report.tipo === "actividad_grupal" ? "Motivo de la sugerencia" : "Motivo sugerido desde la app";
  }

  return report.tipo === "actividad_grupal" ? "Razón del ajuste administrativo" : "Razón del ajuste administrativo";
}

const tipoConfig: Record<string, { label: string; color: string; icon: React.ElementType }> = {
  mantenimiento_preventivo: {
    label: "Mant. Preventivo",
    color: "bg-blue-500/10 text-blue-400 border-blue-500/20",
    icon: Wrench,
  },
  visita_tecnica: {
    label: "Visita Técnica",
    color: "bg-cyan-neon/10 text-cyan-neon border-cyan-neon/20",
    icon: ClipboardCheck,
  },
  recorrido: {
    label: "Recorrido",
    color: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
    icon: Route,
  },
  actividad_grupal: {
    label: "Actividad Grupal",
    color: "bg-purple-500/10 text-purple-400 border-purple-500/20",
    icon: Users,
  },
  // Legacy value present in reportes_actividad.tipo
  actividad: {
    label: "Actividad",
    color: "bg-purple-500/10 text-purple-400 border-purple-500/20",
    icon: Users,
  },
};

const defaultTipoConfig = {
  label: "Actividad",
  color: "bg-secondary text-muted-foreground border-border/50",
  icon: FileText,
};

function getTipoConfig(tipo: string) {
  return tipoConfig[tipo] || defaultTipoConfig;
}

function getVisitCategoryLabel(tipoVisita?: ActivityReport["tipoVisita"]) {
  if (tipoVisita === "garantia") return "Garantía";
  if (tipoVisita === "emergencia") return "Emergencia";
  if (tipoVisita === "entregas") return "Entregas";
  if (tipoVisita === "imprevisto") return "Imprevisto";
  return "Sin categoría";
}

function canSendApprovalReportEmail(report: ActivityReport) {
  return report.tipo === "mantenimiento_preventivo" || report.tipo === "visita_tecnica";
}

const estadoAprobacionConfig = {
  pendiente: { label: "Pendiente", color: "bg-amber-500/10 text-amber-400 border-amber-500/20", icon: Clock },
  aprobado: { label: "Aprobado", color: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20", icon: CheckCircle2 },
  rechazado: { label: "Rechazado", color: "bg-red-500/10 text-red-400 border-red-500/20", icon: XCircle },
};

interface ApprovalTableRow {
  id: string;
  report: ActivityReport;
  reports: ActivityReport[];
  tipo: ActivityReport["tipo"];
  estadoAprobacionLider: ActivityReport["estadoAprobacionLider"];
  fechaAprobacionLider?: string;
  costoActividad: number;
  participantCount: number;
  participantNames: string[];
  isShared: boolean;
}

interface SharedParticipantDraft {
  reportId: string;
  tecnicoId: string;
  nombre: string;
  percentage: string;
  amount: string;
  periodoId?: string;
  visitId?: string;
  defaultCost: number;
}

function dedupeSharedParticipantDrafts(drafts: SharedParticipantDraft[]) {
  const draftsByTechnician = new Map<string, SharedParticipantDraft>();

  drafts.forEach((draft) => {
    const current = draftsByTechnician.get(draft.tecnicoId);

    if (!current) {
      draftsByTechnician.set(draft.tecnicoId, draft);
      return;
    }

    if (!draft.reportId.startsWith("reg-") && current.reportId.startsWith("reg-")) {
      draftsByTechnician.set(draft.tecnicoId, draft);
    }
  });

  return Array.from(draftsByTechnician.values());
}

function getPreventiveMaintenanceCanonicalKey(report: ActivityReport) {
  if (report.tipo !== "mantenimiento_preventivo") return report.id;

  if (report.mantenimientoId) {
    return `maintenance:${report.mantenimientoId}:${report.mantenimientoParticipanteId || report.tecnicoId}`;
  }

  return [
    report.periodoId || "sin-periodo",
    report.grupoId || "sin-grupo",
    report.clienteId || "sin-cliente",
    normalizeSearchValue(report.descripcion),
    normalizeSearchValue(report.especificacion),
  ].join("|");
}

function rankPreventiveMaintenanceReport(report: ActivityReport) {
  let score = 0;
  if (report.mantenimientoParticipanteId) score += 8;
  if (report.mantenimientoId) score += 4;
  if ((Number(report.costoActividad ?? 0) || 0) > 0) score += 2;
  if ((Number(report.porcentajeParticipacion ?? 0) || 0) > 0) score += 1;
  return score;
}

function isLegacyGroupDraftReportId(reportId: string) {
  return reportId.startsWith("reg-");
}

export default function AprobacionesPage() {
  const [reports, setReports] = useState<ActivityReport[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [contracts, setContracts] = useState<MaintenanceContract[]>([]);
  const [groups, setGroups] = useState<WorkGroup[]>([]);
  const [periods, setPeriods] = useState<LiquidationPeriod[]>([]);
  const [selectedPeriodId, setSelectedPeriodId] = useState("");
  const [companySettings, setCompanySettings] = useState<CompanySettings | null>(null);
  const [activeTab, setActiveTab] = useState("preventivos");
  const [search, setSearch] = useState("");
  const [tecnicoFilter, setTecnicoFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [estadoFilter, setEstadoFilter] = useState<string>("todos");
  const [grupoFilter, setGrupoFilter] = useState<string>("todos");
  const [selectedReport, setSelectedReport] = useState<ActivityReport | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [processingLabel, setProcessingLabel] = useState<string | null>(null);
  const [approvingReportId, setApprovingReportId] = useState<string | null>(null);
  const [editableCost, setEditableCost] = useState("");
  const [sharedParticipantDrafts, setSharedParticipantDrafts] = useState<SharedParticipantDraft[]>([]);
  const [savingCost, setSavingCost] = useState(false);
  const [savingParticipantSplit, setSavingParticipantSplit] = useState(false);
  const [editableClientCost, setEditableClientCost] = useState("");
  const [savingClientCost, setSavingClientCost] = useState(false);
  const [defaultVisitCost, setDefaultVisitCost] = useState("");
  const [savingDefaultVisitCost, setSavingDefaultVisitCost] = useState(false);
  const [deletingReportId, setDeletingReportId] = useState<string | null>(null);
  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string | null>(null);
  const [uploadingEvidence, setUploadingEvidence] = useState(false);
  const [evidenceUploadMessage, setEvidenceUploadMessage] = useState<string | null>(null);
  const activeReportIdRef = useRef<string | null>(null);
  const evidenceInputRef = useRef<HTMLInputElement | null>(null);
  const reportsRequestRef = useRef(0);
  const reportsScopeRef = useRef<string | null>(null);
  const [reportsRefreshing, setReportsRefreshing] = useState(false);

  // Paginación
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const loadReportsForPeriod = useCallback(async (periodId: string) => {
    const requestId = ++reportsRequestRef.current;
    setReportsRefreshing(true);
    try {
      const filters = periodId && periodId !== ALL_PERIODS_VALUE ? { periodoId: periodId } : {};
      const nextReports = normalizeSharedVisitRowsForUi(await getReportesActividad(filters));
      if (requestId !== reportsRequestRef.current) return;
      reportsScopeRef.current = periodId;
      setReports(nextReports);
    } catch (error) {
      if (requestId === reportsRequestRef.current) {
        console.error("Error cargando reportes del período en aprobaciones:", error);
        setReports([]);
      }
    } finally {
      if (requestId === reportsRequestRef.current) setReportsRefreshing(false);
    }
  }, []);

  const handlePeriodChange = useCallback((periodId: string) => {
    setSelectedPeriodId(periodId);
    setReports([]);
    setSelectedReport(null);
    setDetailOpen(false);
    reportsScopeRef.current = null;
    void loadReportsForPeriod(periodId);
  }, [loadReportsForPeriod]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      // Periods are tiny and determine the default scope. Fetching the report
      // history before knowing the selected period made this screen process
      // every evidence and delivery in the database on first paint.
      const periodResult = await Promise.allSettled([getPeriodos()]);
      const p = periodResult[0].status === "fulfilled" ? periodResult[0].value : [];
      const defaultPeriodId = getLatestPeriodId(p);
      const [reportsResult, usersResult, clientsResult, contractsResult, groupsResult, settingsResult] = await Promise.allSettled([
        getReportesActividad(defaultPeriodId === ALL_PERIODS_VALUE ? {} : { periodoId: defaultPeriodId }),
        getUsuarios(),
        getClientes(),
        getContratos(),
        getGrupos(),
        getConfiguracion(),
      ]);

      const r = reportsResult.status === "fulfilled" ? reportsResult.value : [];
      const u = usersResult.status === "fulfilled" ? usersResult.value : [];
      const c = clientsResult.status === "fulfilled" ? clientsResult.value : [];
      const ct = contractsResult.status === "fulfilled" ? contractsResult.value : [];
      const g = groupsResult.status === "fulfilled" ? groupsResult.value : [];
      const s = settingsResult.status === "fulfilled" ? settingsResult.value : null;

      if (periodResult[0].status === "rejected") console.error("Error cargando períodos en aprobaciones:", periodResult[0].reason);
      if (reportsResult.status === "rejected") console.error("Error cargando reportes en aprobaciones:", reportsResult.reason instanceof Error ? reportsResult.reason.message : JSON.stringify(reportsResult.reason));
      if (usersResult.status === "rejected") console.error("Error cargando usuarios en aprobaciones:", usersResult.reason);
      if (clientsResult.status === "rejected") console.error("Error cargando clientes en aprobaciones:", clientsResult.reason);
      if (contractsResult.status === "rejected") console.error("Error cargando contratos en aprobaciones:", contractsResult.reason);
      if (groupsResult.status === "rejected") console.error("Error cargando grupos en aprobaciones:", groupsResult.reason);
      if (settingsResult.status === "rejected") console.error("Error cargando configuración en aprobaciones:", settingsResult.reason);

      const normalizedReports = normalizeSharedVisitRowsForUi(r);
      setReports(normalizedReports); setUsers(u); setClients(c); setContracts(ct); setGroups(g); setCompanySettings(s); setPeriods(p);
      reportsScopeRef.current = defaultPeriodId;
      setSelectedPeriodId((current) => {
        if (current === ALL_PERIODS_VALUE) return current;
        if (current && p.some((period) => period.id === current)) return current;
        return getLatestPeriodId(p);
      });
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshReports = useCallback(async (reportId?: string | null) => {
    const requestId = ++reportsRequestRef.current;
    const filters = selectedPeriodId && selectedPeriodId !== ALL_PERIODS_VALUE ? { periodoId: selectedPeriodId } : {};
    const refreshedReports = normalizeSharedVisitRowsForUi(await getReportesActividad(filters));
    if (requestId !== reportsRequestRef.current) return;
    reportsScopeRef.current = selectedPeriodId;
    setReports(refreshedReports);

    if (!reportId) {
      setSelectedReport(null);
      return;
    }

    setSelectedReport(refreshedReports.find((item) => item.id === reportId) || null);
  }, [selectedPeriodId]);

  const sharedActivityStats = useMemo(() => {
    const totalByKey = new Map<string, number>();
    const countByKey = new Map<string, number>();
    const percentageByReportId = new Map<string, number>();

    reports.forEach((report) => {
      if (!usesSharedBasePricing(report)) return;

      const key = getSharedPricingIdentity(report);
      totalByKey.set(key, (totalByKey.get(key) ?? 0) + (Number(report.costoActividad) || 0));
      countByKey.set(key, (countByKey.get(key) ?? 0) + 1);
    });

    reports.forEach((report) => {
      if (!usesSharedBasePricing(report)) return;

      const key = getSharedPricingIdentity(report);
      const total = totalByKey.get(key) ?? 0;
      const explicitPercentage = Number(report.porcentajeParticipacion ?? 0) || 0;

      if (explicitPercentage > 0) {
        percentageByReportId.set(report.id, explicitPercentage);
        return;
      }

      if (total > 0) {
        percentageByReportId.set(report.id, Number((((Number(report.costoActividad) || 0) / total) * 100).toFixed(2)));
        return;
      }

      const count = countByKey.get(key) ?? 1;
      percentageByReportId.set(report.id, Number((100 / count).toFixed(2)));
    });

    return { totalByKey, percentageByReportId };
  }, [reports]);

  const getActivityTotalForReport = useCallback(
    (report: ActivityReport) => {
      if (!usesSharedBasePricing(report)) return report.costoActividad;

      // A maintenance has one canonical technical value. Do not derive its
      // total from delivered participant rows: when only one technician has
      // submitted, the other row can legitimately still be zero/pending.
      if (report.tipo === "mantenimiento_preventivo") {
        return getSharedGroupBaseValue(report);
      }

      if (isSharedVisit(report)) {
        return getSharedGroupBaseValue(report);
      }

      return sharedActivityStats.totalByKey.get(getSharedPricingIdentity(report)) ?? getSharedGroupBaseValue(report);
    },
    [sharedActivityStats.totalByKey]
  );

  const getParticipationPercentageForReport = useCallback(
    (report: ActivityReport) => {
      if (!usesSharedBasePricing(report)) return 100;
      return sharedActivityStats.percentageByReportId.get(report.id) ?? 100;
    },
    [sharedActivityStats.percentageByReportId]
  );

  const calculateTechnicalCostForReport = useCallback(
    (report: ActivityReport, activityTotal: number) => {
      if (!usesSharedBasePricing(report)) return Math.round(activityTotal);

      const percentage = getParticipationPercentageForReport(report);
      return Math.round((activityTotal * percentage) / 100);
    },
    [getParticipationPercentageForReport]
  );

  const getEditableValueForReport = useCallback(
    (report: ActivityReport) => {
      if (usesSharedBasePricing(report)) {
        return getActivityTotalForReport(report);
      }

      if (
        report.tipo === "visita_tecnica"
        && report.costoActividad <= 0
        && !report.valorModificado
        && !report.motivoModificacionValor
      ) {
        return companySettings?.costoVisitaTecnicaDefault || 0;
      }

      return report.costoActividad;
    },
    [companySettings, getActivityTotalForReport]
  );

  useEffect(() => { loadData(); }, [loadData]);

  // Los técnicos reportan desde el aplicativo mientras esta pantalla está abierta.
  // Al volver a la ventana se recargan los reportes del período para no mostrar
  // una lista vacía o desactualizada.
  useEffect(() => {
    const onFocus = () => {
      if (selectedPeriodId) void loadReportsForPeriod(selectedPeriodId);
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [loadReportsForPeriod, selectedPeriodId]);

  useEffect(() => {
    setDefaultVisitCost(companySettings ? String(companySettings.costoVisitaTecnicaDefault) : "");
  }, [companySettings]);

  const costDraft = Number(editableCost || 0);
  const isCostDirty = selectedReport ? costDraft !== getEditableValueForReport(selectedReport) : false;
  const usersById = useMemo(
    () => new Map(users.map((user) => [user.id, user])),
    [users]
  );
  const clientsById = useMemo(
    () => new Map(clients.map((client) => [client.id, client])),
    [clients]
  );
  const groupsById = useMemo(
    () => new Map(groups.map((group) => [group.id, group])),
    [groups]
  );
  const getParticipantName = useCallback((tecnicoId: string) => {
    const tech = usersById.get(tecnicoId);
    return [tech?.nombre, tech?.apellido].filter(Boolean).join(" ") || "Técnico sin nombre";
  }, [usersById]);
  const getSharedReportsForReport = useCallback((report: ActivityReport) => {
    if (!usesSharedBasePricing(report)) return [report];
    const sharedKey = getVisualActivityIdentity(report);
    return reports.filter((item) => usesSharedBasePricing(item) && getVisualActivityIdentity(item) === sharedKey);
  }, [reports]);
  const getEvidenceCountForReport = useCallback((report: ActivityReport) => {
    return (report.fotosAntes?.length || 0)
      + (report.fotosDespues?.length || 0)
      + (report.fotoBitacora ? 1 : 0)
      + (report.fotoHerramienta ? 1 : 0)
      + (report.fotoEvidencia ? 1 : 0);
  }, []);
  const selectedPeriod = useMemo(
    () => periods.find((period) => period.id === selectedPeriodId),
    [periods, selectedPeriodId]
  );
  const hasSelectedPeriod = selectedPeriodId === ALL_PERIODS_VALUE || !!selectedPeriod;
  const periodScopedReports = useMemo(
    () => selectedPeriodId === ALL_PERIODS_VALUE
      ? reports
      : selectedPeriodId
        ? reports.filter((report) => report.periodoId === selectedPeriodId)
        : [],
    [reports, selectedPeriodId]
  );
  const getDefaultCostForReport = useCallback(
    (report: ActivityReport) => {
      if (report.tipo === "visita_tecnica") {
        return report.costoActividadDefault ?? companySettings?.costoVisitaTecnicaDefault ?? 0;
      }
      return report.costoActividadDefault ?? 0;
    },
    [companySettings]
  );
  const buildSharedParticipantDrafts = useCallback((report: ActivityReport) => {
    const sharedReports = getSharedReportsForReport(report);
    const sharedTotal = Math.max(0, Math.round(getActivityTotalForReport(report)));
    return dedupeSharedParticipantDrafts(sharedReports.map((item) => ({
      reportId: item.id,
      tecnicoId: item.tecnicoId,
      nombre: getParticipantName(item.tecnicoId),
      percentage: String(getParticipationPercentageForReport(item)),
      // A participant that has not submitted yet can have no delivered value
      // in the activity row. The administrator still needs to see and edit a
      // complete reparto for the single canonical maintenance.
      amount: String(item.costoActividad > 0
        ? item.costoActividad
        : Math.round((sharedTotal * getParticipationPercentageForReport(item)) / 100)),
      periodoId: item.periodoId,
      visitId: item.visitaTecnicaId,
      defaultCost: getDefaultCostForReport(item),
    })));
  }, [getActivityTotalForReport, getDefaultCostForReport, getParticipantName, getParticipationPercentageForReport, getSharedReportsForReport]);
  const normalizeParticipantDrafts = useCallback((nextDrafts: SharedParticipantDraft[]) => {
    return nextDrafts.map((draft) => ({
      ...draft,
      amount: String(Math.max(0, Math.round(Number(draft.amount || 0) || 0))),
      percentage: String(Math.max(0, Number(draft.percentage || 0) || 0)),
    }));
  }, []);
  const syncParticipantDraftAmounts = useCallback((nextDrafts: SharedParticipantDraft[]) => {
    const normalized = normalizeParticipantDrafts(nextDrafts);
    const totalAmount = normalized.reduce((sum, draft) => sum + (Number(draft.amount || 0) || 0), 0);

    return normalized.map((draft, index) => {
      const amountValue = Math.max(0, Number(draft.amount || 0) || 0);
      const normalizedPercentage = totalAmount > 0
        ? index === normalized.length - 1
          ? Number((100 - normalized.slice(0, index).reduce((sum, item) => {
            const currentAmount = Math.max(0, Number(item.amount || 0) || 0);
            return sum + Number(((currentAmount / totalAmount) * 100).toFixed(2));
          }, 0)).toFixed(2))
          : Number(((amountValue / totalAmount) * 100).toFixed(2))
        : Number((100 / Math.max(normalized.length, 1)).toFixed(2));

      return {
        ...draft,
        percentage: String(Math.max(0, normalizedPercentage)),
        amount: String(amountValue),
      };
    });
  }, [normalizeParticipantDrafts]);
  const redistributeParticipantDraftAmounts = useCallback((nextDrafts: SharedParticipantDraft[], nextTotal: number) => {
    const normalizedTotal = Math.max(0, Math.round(Number(nextTotal) || 0));
    if (nextDrafts.length === 0) return nextDrafts;

    const normalizedDrafts = normalizeParticipantDrafts(nextDrafts);
    const currentPercentageTotal = normalizedDrafts.reduce((sum, draft) => sum + (Number(draft.percentage || 0) || 0), 0);

    const normalizedPercentages = currentPercentageTotal > 0
      ? normalizedDrafts.map((draft, index) => {
        if (index === normalizedDrafts.length - 1) {
          const assigned = normalizedDrafts.slice(0, index).reduce((sum, item) => {
            const currentPercentage = Number(item.percentage || 0) || 0;
            return sum + Number(((currentPercentage / currentPercentageTotal) * 100).toFixed(2));
          }, 0);

          return Number((100 - assigned).toFixed(2));
        }

        return Number((((Number(draft.percentage || 0) || 0) / currentPercentageTotal) * 100).toFixed(2));
      })
      : normalizedDrafts.map((_, index) => index === normalizedDrafts.length - 1
        ? Number((100 - ((100 / normalizedDrafts.length) * index)).toFixed(2))
        : Number((100 / normalizedDrafts.length).toFixed(2))
      );

    if (normalizedTotal === 0) {
      return normalizedDrafts.map((draft, index) => ({
        ...draft,
        amount: "0",
        percentage: String(Math.max(0, normalizedPercentages[index] || 0)),
      }));
    }

    let assigned = 0;

    return normalizedDrafts.map((draft, index) => {
      const currentPercentage = Math.max(0, normalizedPercentages[index] || 0);
      const amount = index === normalizedDrafts.length - 1
        ? normalizedTotal - assigned
        : Math.max(0, Math.round((currentPercentage / 100) * normalizedTotal));

      assigned += amount;
      return {
        ...draft,
        amount: String(amount),
        percentage: String(currentPercentage),
      };
    });
  }, [normalizeParticipantDrafts]);
  const rebalanceParticipantDraftsForTotal = useCallback((nextDrafts: SharedParticipantDraft[], nextTotal: number) => {
    return syncParticipantDraftAmounts(redistributeParticipantDraftAmounts(nextDrafts, nextTotal));
  }, [redistributeParticipantDraftAmounts, syncParticipantDraftAmounts]);
  const getNormalizedSharedParticipantDrafts = useCallback(() => {
    return normalizeParticipantDrafts(sharedParticipantDrafts).map((draft) => ({
      ...draft,
      percentage: Number(draft.percentage || 0) || 0,
      amount: Number(draft.amount || 0) || 0,
    }));
  }, [normalizeParticipantDrafts, sharedParticipantDrafts]);
  const handleSharedParticipantAmountChange = useCallback((reportId: string, value: string) => {
    setSharedParticipantDrafts((current) => {
      const next = syncParticipantDraftAmounts(
        current.map((draft) => {
          if (draft.reportId !== reportId) return draft;
          return {
            ...draft,
            amount: String(Math.max(0, Number(value || 0))),
          };
        })
      );
      const nextTotal = next.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);
      setEditableCost(String(nextTotal));
      return next;
    });
  }, [syncParticipantDraftAmounts]);
  const handleSharedParticipantPercentageChange = useCallback((reportId: string, value: string) => {
    setSharedParticipantDrafts((current) => {
      const next = current.map((draft) => draft.reportId === reportId
        ? { ...draft, percentage: value }
        : draft);
      const totalPercentage = next.reduce((sum, draft) => sum + Math.max(0, Number(draft.percentage || 0) || 0), 0);
      let assigned = 0;
      return next.map((draft, index) => {
        const percentage = Math.max(0, Number(draft.percentage || 0) || 0);
        const amount = index === next.length - 1
          ? Math.max(0, Math.round(costDraft - assigned))
          : totalPercentage > 0
            ? Math.max(0, Math.round((percentage / totalPercentage) * costDraft))
            : 0;
        assigned += amount;
        return { ...draft, amount: String(amount) };
      });
    });
  }, [costDraft]);
  const handleEditableCostChange = useCallback((value: string) => {
    setEditableCost(value);

    if (!selectedReport || !usesSharedBasePricing(selectedReport)) return;

    setSharedParticipantDrafts((current) => {
      if (current.length === 0) return current;
      return rebalanceParticipantDraftsForTotal(current, Number(value || 0));
    });
  }, [rebalanceParticipantDraftsForTotal, selectedReport]);
  useEffect(() => {
    if (!selectedReport) {
      setEditableCost("");
      setSharedParticipantDrafts([]);
      setEditableClientCost("");
      setSaveSuccessMessage(null);
      setEvidenceUploadMessage(null);
      activeReportIdRef.current = null;
      return;
    }

    // Only reset if the report ID changed to avoid resetting while typing or after a background refresh
    if (activeReportIdRef.current === selectedReport.id) {
      return;
    }
    
    activeReportIdRef.current = selectedReport.id;
    setEditableCost(String(getEditableValueForReport(selectedReport)));
    setEditableClientCost(selectedReport.tipo === "visita_tecnica" ? String(selectedReport.costoCliente ?? 0) : "");
    setSharedParticipantDrafts(usesSharedBasePricing(selectedReport)
      ? syncParticipantDraftAmounts(buildSharedParticipantDrafts(selectedReport))
      : []);
    setSaveSuccessMessage(null);
    setEvidenceUploadMessage(null);
  }, [buildSharedParticipantDrafts, getEditableValueForReport, selectedReport, syncParticipantDraftAmounts]);
  const isSharedParticipantDraftDirty = useMemo(() => {
    if (!selectedReport || !usesSharedBasePricing(selectedReport)) return false;

    const currentDrafts = normalizeParticipantDrafts(buildSharedParticipantDrafts(selectedReport));
    const nextDrafts = normalizeParticipantDrafts(sharedParticipantDrafts);

    if (currentDrafts.length !== nextDrafts.length) return true;

    return nextDrafts.some((draft) => {
      const currentDraft = currentDrafts.find((item) => item.reportId === draft.reportId);
      if (!currentDraft) return true;

      return currentDraft.percentage !== draft.percentage || currentDraft.amount !== draft.amount;
    });
  }, [buildSharedParticipantDrafts, normalizeParticipantDrafts, selectedReport, sharedParticipantDrafts]);
  const sharedParticipantsDraftSummary = useMemo(() => {
    const participants = getNormalizedSharedParticipantDrafts();
    const totalAmount = participants.reduce((sum, participant) => sum + participant.amount, 0);
    const totalPercentage = Number(participants.reduce((sum, participant) => sum + participant.percentage, 0).toFixed(2));
    const isAmountBalanced = totalAmount === costDraft;
    const hasValidPercentages = participants.every((participant) => participant.percentage >= 0 && participant.percentage <= 100);
    const isPercentageBalanced = hasValidPercentages && Math.abs(totalPercentage - 100) <= 0.05;

    return {
      participants,
      totalAmount,
      totalPercentage,
      hasValidPercentages,
      isAmountBalanced,
      isPercentageBalanced,
      canSave: participants.length > 0 && isAmountBalanced && isPercentageBalanced,
    };
  }, [costDraft, getNormalizedSharedParticipantDrafts]);
  const applySharedGroupBaseToReport = useCallback((report: ActivityReport, nextBaseValue: number) => {
    if (!usesSharedBasePricing(report)) return report;

    const previousTotal = getActivityTotalForReport(report);
    const derivedPercentage = getParticipationPercentageForReport(report);

    return {
      ...report,
      costoActividad: calculateTechnicalCostForReport(report, nextBaseValue),
      porcentajeParticipacion: derivedPercentage,
      valorActividadBaseGlobal: report.valorActividadBaseGlobal ?? previousTotal,
      valorActividadAplicadoGlobal: nextBaseValue,
      valorModificado: nextBaseValue !== (report.valorActividadBaseGlobal ?? previousTotal),
    };
  }, [calculateTechnicalCostForReport, getActivityTotalForReport, getParticipationPercentageForReport]);

  const buildMultilineText = useCallback((parts: Array<string | undefined | null>) => {
    return buildReportMultilineText(parts);
  }, []);

  const getSafeFileSegment = useCallback((value: string) => {
    return value
      .trim()
      .replace(/\s+/g, "_")
      .replace(/[^a-zA-Z0-9_-]/g, "") || "reporte";
  }, []);

  const getReportEmailContext = useCallback((report: ActivityReport) => {
    const client = report.clienteId ? clientsById.get(report.clienteId) : null;
    const reportYear = report.fecha ? new Date(`${report.fecha}T00:00:00`).getFullYear() : new Date().getFullYear();
    const contract = report.clienteId
      ? contracts.find((item) => item.clienteId === report.clienteId && item.anio === reportYear)
      : undefined;
    const tech = usersById.get(report.tecnicoId);
    const group = groupsById.get(report.grupoId);
    const tipo = getTipoConfig(String(report.tipo));
    const companyName = companySettings?.nombre || "SOLUCIONES & AUTOMATIZACIONES S.A.S.";
    const operationalEmail = companySettings?.correoEmpresa || DEFAULT_NOTIFICATION_BCC;
    const tecnicoNombre = tech ? `${tech.nombre} ${tech.apellido}`.trim() : "No disponible";
    const clienteNombre = client?.contacto || client?.nombre || "Cliente";
    const edificio = client?.edificio || group?.nombre || tipo.label;
    const puertasDetalle = report.tipo === "mantenimiento_preventivo" || report.tipo === "visita_tecnica"
      ? formatClientDoorBreakdown(contract || client)
      : undefined;
    const fileBaseName = getSafeFileSegment(client?.edificio || group?.nombre || tipo.label);
    const maintenanceDetail = getReportServiceDetail(report);
    const normalizedObservaciones = getDisplayReportObservations(report);
    const resumen = maintenanceDetail || report.descripcion || report.especificacion || normalizedObservaciones || `Servicio de ${tipo.label.toLowerCase()}`;

    const detailLines = (() => {
      if (report.tipo === "visita_tecnica") {
        return buildMultilineText([
          report.descripcion,
          normalizedObservaciones,
        ]);
      }

      if (report.tipo === "recorrido") {
        return buildMultilineText([
          report.puntoPartida ? `Punto de partida: ${report.puntoPartida}` : undefined,
          report.puntoLlegada ? `Punto de llegada: ${report.puntoLlegada}` : undefined,
          report.tipoRecorrido ? `Tipo de recorrido: ${report.tipoRecorrido === "con_herramienta" ? "Con herramienta" : "Normal"}` : undefined,
          report.fotoHerramienta ? "Incluye evidencia fotográfica de herramienta." : undefined,
          normalizedObservaciones,
        ]);
      }

      if (report.tipo === "actividad_grupal") {
        return buildMultilineText([
          report.descripcion,
          report.especificacion ? `Especificación: ${report.especificacion}` : undefined,
          normalizedObservaciones,
        ]);
      }

      if (report.tipo === "mantenimiento_preventivo") {
        return buildMultilineText([
          maintenanceDetail,
          normalizedObservaciones,
          !maintenanceDetail ? report.descripcion : undefined,
        ]);
      }

      return buildMultilineText([
        report.descripcion,
        normalizedObservaciones,
      ]);
    })();

    const pdfData = {
      titulo:
        report.tipo === "mantenimiento_preventivo"
          ? "REPORTE DE MANTENIMIENTO PREVENTIVO"
          : report.tipo === "visita_tecnica"
            ? "REPORTE DE RECORRIDO VISTA"
            : report.tipo === "recorrido"
              ? "REPORTE DE RECORRIDO"
              : "REPORTE DE ACTIVIDAD GRUPAL",
      subtitulo:
        report.tipo === "visita_tecnica"
          ? "Actividad aprobada en módulo de aprobaciones"
          : report.tipo === "recorrido"
            ? report.tipoRecorrido === "con_herramienta"
              ? "Recorrido con herramienta"
              : "Recorrido normal"
            : undefined,
      empresa: companyName,
      fecha: report.fecha,
      tecnico: tecnicoNombre,
      cliente: client?.nombre || "—",
      edificio,
      puertasDetalle,
      direccionCliente: client?.direccion || "—",
      correoCliente: client?.correo || "—",
      observaciones: detailLines || resumen,
      fotosAntes: report.fotosAntes,
      fotosDespues: report.fotosDespues,
      firmaUrl: report.firmaReceptor,
      receptor: report.datosReceptor,
    };

    const template =
      report.tipo === "mantenimiento_preventivo"
        ? "maintenance-report"
        : report.tipo === "visita_tecnica"
          ? "technical-visit-report"
          : "approval-report";

    const templateData =
      report.tipo === "mantenimiento_preventivo"
        ? {
          companyName,
          clienteNombre,
          edificio,
          fecha: report.fecha,
          tecnicoNombre,
          observaciones: detailLines || resumen,
        }
        : report.tipo === "visita_tecnica"
          ? {
            companyName,
            clienteNombre,
            edificio,
            fecha: report.fecha,
            tecnicoNombre,
            tipoVisita: "aprobada",
            descripcion: report.descripcion,
            observaciones: normalizedObservaciones,
          }
          : {
            companyName,
            clienteNombre,
            edificio,
            fecha: report.fecha,
            tecnicoNombre,
            tipoInforme: tipo.label,
            resumen,
            observaciones: detailLines !== resumen ? detailLines : undefined,
          };

    return {
      client,
      tech,
      tipo,
      companyName,
      operationalEmail,
      tecnicoNombre,
      clienteNombre,
      edificio,
      pdfData,
      template,
      templateData,
      subject: `Reporte de ${tipo.label.toLowerCase()} - ${edificio}`,
      filename: `${getSafeFileSegment(tipo.label)}_${fileBaseName}_${report.fecha}.pdf`,
      ccRecipients: [client?.correoAliado, operationalEmail].filter(Boolean),
    };
  }, [buildMultilineText, clientsById, companySettings, contracts, getSafeFileSegment, groupsById, usersById]);

  const sendApprovalEmail = useCallback(async (report: ActivityReport) => {
    if (!canSendApprovalReportEmail(report)) {
      return;
    }

    const context = getReportEmailContext(report);

    if (!context.client?.correo) {
      console.warn("Aprobación sin correo de cliente, se omite envío automático:", report.id);
      return;
    }

    const pdfBase64 = await generateReportePDF(context.pdfData, true) as string;
    const base64Content = pdfBase64.split(",")[1];

    const response = await fetch("/api/send-email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        to: context.client.correo,
        cc: context.ccRecipients,
        subject: context.subject,
        template: context.template,
        data: context.templateData,
        replyTo: context.operationalEmail,
        pdfAttachment: {
          filename: context.filename,
          base64: base64Content,
        },
      }),
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new Error(payload?.error || "No se pudo enviar el correo de aprobación.");
    }
  }, [getReportEmailContext]);

  const persistCost = useCallback(async (
    report: ActivityReport,
    nextCost: number,
    options?: {
      sharedParticipants?: Array<{
        reportId: string;
        tecnicoId: string;
        percentage: number;
        amount: number;
        periodoId?: string;
        visitId?: string;
        defaultCost: number;
      }>;
    }
  ) => {
    if (usesSharedBasePricing(report)) {
      const sharedKey = getVisualActivityIdentity(report);

      if (isGroupActivity(report)) {
        const realSourceParticipant = options?.sharedParticipants?.find((participant) => !isLegacyGroupDraftReportId(participant.reportId));
        const sourceReportId = !report.id.startsWith("reg-")
          ? report.id
          : realSourceParticipant?.reportId;

        await updateActividadGrupalBaseAdmin(report.registroActividadId || sourceReportId || report.id, nextCost, {
          sourceReportId,
          participantOverrides: options?.sharedParticipants?.map((participant) => ({
            reportId: participant.reportId,
            tecnicoId: participant.tecnicoId,
            percentage: participant.percentage,
            valorGanado: participant.amount,
            periodoId: participant.periodoId,
          })),
        });
      } else {
        await updateCostoActividadAdmin(report.id, nextCost, {
          sharedVisitParticipants: options?.sharedParticipants?.map((participant) => ({
            reportId: participant.reportId,
            tecnicoId: participant.tecnicoId,
            percentage: participant.percentage,
            valorGanado: participant.amount,
            periodoId: participant.periodoId,
            visitId: participant.visitId,
            maintenanceId: report.mantenimientoId,
            defaultCost: participant.defaultCost,
          })),
          visitId: report.visitaTecnicaId,
        });
      }

      setReports((prev) => prev.map((item) => {
        if (!usesSharedBasePricing(item) || getVisualActivityIdentity(item) !== sharedKey) return item;
        const participantOverride = options?.sharedParticipants?.find((participant) => participant.reportId === item.id);
        const nextReport = applySharedGroupBaseToReport(item, nextCost);
        return participantOverride
          ? {
            ...nextReport,
            costoActividad: participantOverride.amount,
            porcentajeParticipacion: participantOverride.percentage,
          }
          : nextReport;
      }));
      setSelectedReport((prev) => {
        if (!prev || !usesSharedBasePricing(prev) || getVisualActivityIdentity(prev) !== sharedKey) return prev;
        const participantOverride = options?.sharedParticipants?.find((participant) => participant.reportId === prev.id);
        const nextReport = applySharedGroupBaseToReport(prev, nextCost);
        return participantOverride
          ? {
            ...nextReport,
            costoActividad: participantOverride.amount,
            porcentajeParticipacion: participantOverride.percentage,
          }
          : nextReport;
      });
      return;
    }

    await updateCostoActividadAdmin(report.id, nextCost, { visitId: report.visitaTecnicaId });
    const nextVisitModifiedFlag = report.tipo === "visita_tecnica" || report.tipo === "mantenimiento_preventivo"
      ? nextCost !== getDefaultCostForReport(report)
      : report.valorModificado;
    setReports((prev) => prev.map((item) => item.id === report.id
      ? {
        ...item,
        costoActividad: nextCost,
        valorModificado: item.tipo === "visita_tecnica" || item.tipo === "mantenimiento_preventivo" ? nextVisitModifiedFlag : item.valorModificado,
      }
      : item));
    setSelectedReport((prev) => prev && prev.id === report.id
      ? {
        ...prev,
        costoActividad: nextCost,
        valorModificado: prev.tipo === "visita_tecnica" || prev.tipo === "mantenimiento_preventivo" ? nextVisitModifiedFlag : prev.valorModificado,
      }
      : prev);
  }, [applySharedGroupBaseToReport, getDefaultCostForReport]);

  const persistClientCost = useCallback(async (report: ActivityReport, nextCost: number) => {
    if (report.tipo !== "visita_tecnica") {
      throw new Error("El costo cliente solo aplica a visitas técnicas.");
    }

    await updateCostoClienteVisitaAdmin(report.id, nextCost, report.visitaTecnicaId);
    setReports((prev) => prev.map((item) => {
      const isSameVisit = item.id === report.id
        || (!!report.visitaTecnicaId && item.visitaTecnicaId === report.visitaTecnicaId);
      return isSameVisit ? { ...item, costoCliente: nextCost } : item;
    }));
    setSelectedReport((prev) => {
      if (!prev) return prev;
      const isSameVisit = prev.id === report.id
        || (!!report.visitaTecnicaId && prev.visitaTecnicaId === report.visitaTecnicaId);
      return isSameVisit ? { ...prev, costoCliente: nextCost } : prev;
    });
    setEditableClientCost(String(nextCost));
  }, []);

  const handleSaveClientCost = async () => {
    if (!selectedReport || selectedReport.tipo !== "visita_tecnica") return;

    let nextCost: number;
    try {
      nextCost = parseClientCostInput(editableClientCost);
    } catch (error) {
      alert(error instanceof Error ? error.message : "No se pudo interpretar el costo cliente.");
      return;
    }

    if (nextCost === (selectedReport.costoCliente ?? 0)) return;

    setSavingClientCost(true);
    try {
      await persistClientCost(selectedReport, nextCost);
      setSaveSuccessMessage("Costo cliente sincronizado correctamente.");
    } catch (error) {
      console.error("Error actualizando costo cliente desde aprobaciones:", error);
      alert("No se pudo guardar el costo cliente de la visita.");
    } finally {
      setSavingClientCost(false);
    }
  };

  const updateReportStatusInState = useCallback((reportId: string, estado: ActivityReport["estadoAprobacionLider"]) => {
    const nextApprovalDate = estado === "aprobado" ? new Date().toISOString().split("T")[0] : undefined;

    setReports((prev) => prev.map((item) => item.id === reportId
      ? {
        ...item,
        estadoAprobacionLider: estado,
        fechaAprobacionLider: nextApprovalDate,
      }
      : item));

    setSelectedReport((prev) => prev && prev.id === reportId
      ? {
        ...prev,
        estadoAprobacionLider: estado,
        fechaAprobacionLider: nextApprovalDate,
      }
      : prev);
  }, []);

  const handleSaveCost = async () => {
    if (!selectedReport) return;
    if (usesSharedBasePricing(selectedReport) && !sharedParticipantsDraftSummary.canSave) {
      alert("El reparto técnico debe coincidir con el costo total y sumar 100% antes de guardar.");
      return;
    }
    setSavingCost(true);
    try {
      const sharedParticipants = usesSharedBasePricing(selectedReport)
        ? sharedParticipantsDraftSummary.participants.map((participant) => ({
          reportId: participant.reportId,
          tecnicoId: participant.tecnicoId,
          percentage: participant.percentage,
          amount: participant.amount,
          periodoId: participant.periodoId,
          visitId: participant.visitId,
          defaultCost: participant.defaultCost,
        }))
        : undefined;
      await persistCost(selectedReport, costDraft, { sharedParticipants });
      await refreshReports(selectedReport.id);
      setSaveSuccessMessage("Datos sincronizados correctamente.");
      if (usesSharedBasePricing(selectedReport)) {
        setSharedParticipantDrafts(syncParticipantDraftAmounts(
          (sharedParticipants || []).map((participant) => ({
            reportId: participant.reportId,
            tecnicoId: participant.tecnicoId,
            nombre: getParticipantName(participant.tecnicoId),
            percentage: String(participant.percentage),
            amount: String(participant.amount),
            periodoId: participant.periodoId,
            visitId: participant.visitId,
            defaultCost: participant.defaultCost,
          }))
        ));
      }
    } catch (err) {
      console.error("Error actualizando costo de actividad:", err);
    } finally {
      setSavingCost(false);
    }
  };

  const handleGroupEvidenceUpload = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !selectedReport || selectedReport.tipo !== "actividad_grupal") {
      event.target.value = "";
      return;
    }

    if (!file.type.startsWith("image/")) {
      alert("Debes seleccionar una imagen válida para la evidencia.");
      event.target.value = "";
      return;
    }

    setUploadingEvidence(true);
    setEvidenceUploadMessage(null);

    try {
      const sharedReports = getSharedReportsForReport(selectedReport);
      const realSourceParticipant = sharedReports.find((participant) => !isLegacyGroupDraftReportId(participant.id));
      const sourceReportId = !selectedReport.id.startsWith("reg-")
        ? selectedReport.id
        : realSourceParticipant?.id;

      await uploadActividadGrupalEvidenciaAdmin(selectedReport.registroActividadId || sourceReportId || selectedReport.id, file, {
        sourceReportId,
      });
      await refreshReports(selectedReport.id);
      setEvidenceUploadMessage("Foto de evidencia guardada correctamente.");
    } catch (error) {
      console.error("Error guardando evidencia de actividad grupal:", error);
      alert("No se pudo guardar la foto de evidencia.");
    } finally {
      setUploadingEvidence(false);
      event.target.value = "";
    }
  }, [getSharedReportsForReport, refreshReports, selectedReport]);

  const handleSaveParticipantSplit = async () => {
    if (!selectedReport || !usesSharedBasePricing(selectedReport)) return;
    if (!sharedParticipantsDraftSummary.canSave) {
      alert("La suma del reparto debe coincidir con el costo total y los porcentajes deben sumar 100%.");
      return;
    }

    setSavingParticipantSplit(true);
    try {
      const sharedParticipants = sharedParticipantsDraftSummary.participants.map((participant) => ({
        reportId: participant.reportId,
        tecnicoId: participant.tecnicoId,
        percentage: participant.percentage,
        amount: participant.amount,
        periodoId: participant.periodoId,
        visitId: participant.visitId,
        defaultCost: participant.defaultCost,
      }));

      await persistCost(selectedReport, costDraft, { sharedParticipants });
      await refreshReports(selectedReport.id);
      setSaveSuccessMessage("Reparto técnico sincronizado correctamente.");
      setSharedParticipantDrafts(syncParticipantDraftAmounts(
        sharedParticipants.map((participant) => ({
          reportId: participant.reportId,
          tecnicoId: participant.tecnicoId,
          nombre: getParticipantName(participant.tecnicoId),
          percentage: String(participant.percentage),
          amount: String(participant.amount),
          periodoId: participant.periodoId,
          visitId: participant.visitId,
          defaultCost: participant.defaultCost,
        }))
      ));
    } catch (err) {
      console.error("Error guardando reparto técnico:", JSON.stringify(err, Object.getOwnPropertyNames(err || {})));
      alert("No se pudo guardar el reparto técnico. Revisa la consola para más detalle.");
    } finally {
      setSavingParticipantSplit(false);
    }
  };

  const isDefaultVisitCostDirty = Number(defaultVisitCost || 0) !== (companySettings?.costoVisitaTecnicaDefault || 0);

  const handleSaveDefaultVisitCost = async () => {
    setSavingDefaultVisitCost(true);
    try {
      const nextSettings = await updateConfiguracion({
        costoVisitaTecnicaDefault: Number(defaultVisitCost || 0),
      });
      setCompanySettings(nextSettings);
    } catch (err) {
      console.error("Error actualizando costo default de visita técnica:", err);
    } finally {
      setSavingDefaultVisitCost(false);
    }
  };

  const handleApprove = useCallback(async (report: ActivityReport) => {
    setProcessing(true);
    setApprovingReportId(report.id);
    setProcessingLabel("Aprobando actividad..." );
    try {
      if (usesSharedBasePricing(report) && selectedReport?.id === report.id && !sharedParticipantsDraftSummary.canSave) {
        alert("Antes de aprobar, el reparto técnico debe sumar el 100% y coincidir con el costo total.");
        return;
      }
      const sharedParticipants = usesSharedBasePricing(report)
        ? sharedParticipantsDraftSummary.participants.map((participant) => ({
          reportId: participant.reportId,
          tecnicoId: participant.tecnicoId,
          percentage: participant.percentage,
          amount: participant.amount,
          periodoId: participant.periodoId,
          visitId: participant.visitId,
          defaultCost: participant.defaultCost,
        }))
        : undefined;
      const nextCost = selectedReport?.id === report.id ? costDraft : getEditableValueForReport(report);
      if (nextCost !== getEditableValueForReport(report)) {
        await persistCost(report, nextCost, { sharedParticipants });
        report = isGroupActivity(report)
          ? applySharedGroupBaseToReport(report, nextCost)
          : { ...report, costoActividad: nextCost };
      }
      const notificationTargets = usesSharedBasePricing(report) ? getSharedReportsForReport(report) : [report];
      const seenActivityIds = new Set<string>();
      const approvalTargets = notificationTargets.filter((item) => {
        if (item.tipo === "recorrido") return true;
        const key = item.actividadOperativaId || item.id.split(":")[0];
        if (seenActivityIds.has(key)) return false;
        seenActivityIds.add(key);
        return true;
      });
      await Promise.all(approvalTargets.map((item) => updateEstadoAprobacion(item.id, "aprobado")));
      notificationTargets.forEach((item) => updateReportStatusInState(item.id, "aprobado"));
      setDetailOpen(false);
      setSelectedReport(null);

      // Email generation/delivery and notifications are follow-up work. They
      // must not hold the approval UI open after the approval itself is saved.
      void Promise.allSettled(notificationTargets.map(async (item) => {
        const tipo = getTipoConfig(String(item.tipo));
        const [emailResult, notificationResult] = await Promise.allSettled([
          sendApprovalEmail(item),
          createNotificacion({
            usuarioId: item.tecnicoId,
            titulo: "Actividad Aprobada",
            mensaje: `Tu informe de ${tipo.label} del ${item.fecha} ha sido aprobado. Valor: $${item.costoActividad.toLocaleString()}.`,
            tipo: "aprobacion",
            datos: { reporteId: item.id, estado: "aprobado" },
          }),
        ]);
        if (emailResult.status === "rejected") {
          console.error("Error enviando correo de aprobación:", emailResult.reason);
        }
        if (notificationResult.status === "rejected") {
          console.error("Error creando notificación de aprobación:", notificationResult.reason);
        }
      }));
    } catch (err) {
      console.error("Error aprobando:", err);
    } finally {
      setProcessing(false);
      setApprovingReportId(null);
      setProcessingLabel(null);
    }
  }, [applySharedGroupBaseToReport, costDraft, getEditableValueForReport, getSharedReportsForReport, persistCost, selectedReport, sendApprovalEmail, sharedParticipantsDraftSummary, updateReportStatusInState]);

  const handleReject = useCallback(async (report: ActivityReport) => {
    setProcessing(true);
    setProcessingLabel("Rechazando actividad..." );
    try {
      if (usesSharedBasePricing(report) && selectedReport?.id === report.id && !sharedParticipantsDraftSummary.canSave) {
        alert("Antes de rechazar, deja el reparto técnico consistente con el costo total para evitar inconsistencias.");
        return;
      }
      const sharedParticipants = usesSharedBasePricing(report)
        ? sharedParticipantsDraftSummary.participants.map((participant) => ({
          reportId: participant.reportId,
          tecnicoId: participant.tecnicoId,
          percentage: participant.percentage,
          amount: participant.amount,
          periodoId: participant.periodoId,
          visitId: participant.visitId,
          defaultCost: participant.defaultCost,
        }))
        : undefined;
      const nextCost = selectedReport?.id === report.id ? costDraft : getEditableValueForReport(report);
      if (nextCost !== getEditableValueForReport(report)) {
        await persistCost(report, nextCost, { sharedParticipants });
        report = isGroupActivity(report)
          ? applySharedGroupBaseToReport(report, nextCost)
          : { ...report, costoActividad: nextCost };
      }
      const notificationTargets = usesSharedBasePricing(report) ? getSharedReportsForReport(report) : [report];
      const seenActivityIds = new Set<string>();
      const rejectTargets = notificationTargets.filter((item) => {
        if (item.tipo === "recorrido") return true;
        const key = item.actividadOperativaId || item.id.split(":")[0];
        if (seenActivityIds.has(key)) return false;
        seenActivityIds.add(key);
        return true;
      });
      await Promise.all(rejectTargets.map((item) => updateEstadoAprobacion(item.id, "rechazado")));
      await Promise.all(notificationTargets.map(async (item) => {
        const tipo = getTipoConfig(String(item.tipo));
        await createNotificacion({
          usuarioId: item.tecnicoId,
          titulo: "Actividad Rechazada",
          mensaje: `Tu informe de ${tipo.label} del ${item.fecha} ha sido rechazado. Contacta a tu líder para más detalles.`,
          tipo: "aprobacion",
          datos: { reporteId: item.id, estado: "rechazado" },
        });
      }));
      notificationTargets.forEach((item) => updateReportStatusInState(item.id, "rechazado"));
      setDetailOpen(false);
      setSelectedReport(null);
    } catch (err) {
      console.error("Error rechazando:", err);
    } finally {
      setProcessing(false);
      setProcessingLabel(null);
    }
  }, [applySharedGroupBaseToReport, costDraft, getEditableValueForReport, getSharedReportsForReport, persistCost, selectedReport, sharedParticipantsDraftSummary, updateReportStatusInState]);

  const handleReactivate = useCallback(async (report: ActivityReport) => {
    setProcessing(true);
    setProcessingLabel("Revirtiendo aprobación..." );
    try {
      const targets = usesSharedBasePricing(report)
        ? getSharedReportsForReport(report)
        : [report];
      const seenActivityIds = new Set<string>();
      const reactivateTargets = targets.filter((item) => {
        if (item.tipo === "recorrido") return true;
        const key = item.actividadOperativaId || item.id.split(":")[0];
        if (seenActivityIds.has(key)) return false;
        seenActivityIds.add(key);
        return true;
      });
      await Promise.all(reactivateTargets.map((item) => updateEstadoAprobacion(item.id, "pendiente")));
      targets.forEach((item) => updateReportStatusInState(item.id, "pendiente"));
      setDetailOpen(false);
      setSelectedReport(null);
    } catch (err) {
      console.error("Error reactivando actividad:", err);
    } finally {
      setProcessing(false);
      setProcessingLabel(null);
    }
  }, [getSharedReportsForReport, updateReportStatusInState]);

  const handleDelete = useCallback(async (report: ActivityReport) => {
    const confirmed = window.confirm("¿Seguro que deseas eliminar esta actividad? Esta acción no se puede deshacer.");
    if (!confirmed) return;

    setDeletingReportId(report.id);
    setProcessing(true);
    setProcessingLabel("Eliminando actividad..." );
    try {
      const targets = report.tipo === "mantenimiento_preventivo"
        ? [report]
        : usesSharedBasePricing(report)
          ? getSharedReportsForReport(report)
          : [report];
      for (const item of targets) {
        await deleteReporteActividadAdmin(item.id);
      }
      const targetIds = new Set(targets.map((item) => item.id));
      setReports((prev) => prev.filter((item) => !targetIds.has(item.id)));
      if (selectedReport && targetIds.has(selectedReport.id)) {
        setDetailOpen(false);
        setSelectedReport(null);
      }
    } catch (err) {
      console.error("Error eliminando actividad desde aprobaciones:", err);
      alert("No se pudo eliminar la actividad. Intenta nuevamente.");
    } finally {
      setDeletingReportId(null);
      setProcessing(false);
      setProcessingLabel(null);
    }
  }, [getSharedReportsForReport, selectedReport]);

  const groupedReports = useMemo(() => {
    const grouped = new Map<string, ActivityReport[]>();
    const uiScopedReports = dedupeGroupActivityRowsForUi(filterPreventiveMirrorReports(periodScopedReports));
    const canonicalPreventiveByKey = new Map<string, ActivityReport>();

    uiScopedReports.forEach((report) => {
      if (report.tipo !== "mantenimiento_preventivo") return;

      const key = getPreventiveMaintenanceCanonicalKey(report);
      const current = canonicalPreventiveByKey.get(key);
      const currentScore = current ? rankPreventiveMaintenanceReport(current) : -1;
      const nextScore = rankPreventiveMaintenanceReport(report);

      if (!current || nextScore > currentScore || (nextScore === currentScore && (report.fechaCreacion || "") > (current.fechaCreacion || ""))) {
        canonicalPreventiveByKey.set(key, report);
      }
    });

    uiScopedReports.forEach((report) => {
      if (report.tipo === "mantenimiento_preventivo") {
        const canonical = canonicalPreventiveByKey.get(getPreventiveMaintenanceCanonicalKey(report));
        if (canonical && canonical.id !== report.id) return;
      }

      const key = usesSharedBasePricing(report)
        ? `${report.tipo}:${getVisualActivityIdentity(report)}`
        : report.id;
      const current = grouped.get(key) || [];
      current.push(report);
      grouped.set(key, current);
    });

    return Array.from(grouped.values()).map((items) => {
      const uniqueTechnicianItems = Array.from(
        items.reduce((map, item) => {
          if (!map.has(item.tecnicoId) || item.registroActividadId) {
            map.set(item.tecnicoId, item);
          }
          return map;
        }, new Map<string, ActivityReport>()).values()
      );
      const leadReport = pickGroupLeadReport(items);
      const participantNames = Array.from(new Set(uniqueTechnicianItems.map((item) => getParticipantName(item.tecnicoId))));
      const isShared = usesSharedBasePricing(leadReport) && uniqueTechnicianItems.length > 1;
      const approvalDate = items
        .map((item) => item.fechaAprobacionLider)
        .filter(Boolean)
        .sort()
        .at(-1);

      return {
        id: isShared ? `${leadReport.tipo}:${getVisualActivityIdentity(leadReport)}` : leadReport.id,
        report: leadReport,
        reports: uniqueTechnicianItems,
        tipo: leadReport.tipo,
        estadoAprobacionLider: (new Set(items.map((item) => item.estadoAprobacionLider))).size > 1
          ? "pendiente"
          : items.some((item) => item.estadoAprobacionLider === "pendiente")
          ? "pendiente"
          : items.some((item) => item.estadoAprobacionLider === "rechazado")
            ? "rechazado"
            : "aprobado",
        fechaAprobacionLider: approvalDate,
        costoActividad: isShared ? getActivityTotalForReport(leadReport) : leadReport.costoActividad,
        participantCount: participantNames.length,
        participantNames,
        isShared,
      } satisfies ApprovalTableRow;
    });
  }, [getActivityTotalForReport, getParticipantName, periodScopedReports]);
  const preventivos = useMemo(
    // An approval record must remain visible even when evidence is incomplete;
    // hiding it made valid V2 maintenance approvals look as if they did not exist.
    () => groupedReports.filter((row) => row.tipo === "mantenimiento_preventivo"),
    [groupedReports]
  );
  const visitas = useMemo(
    () => groupedReports.filter((row) => row.tipo === "visita_tecnica"),
    [groupedReports]
  );
  const recorridos = useMemo(
    () => groupedReports.filter((row) => row.tipo === "recorrido"),
    [groupedReports]
  );
  const grupales = useMemo(
    () => groupedReports.filter((row) => row.tipo === "actividad_grupal"),
    [groupedReports]
  );

  const filteredRows = useMemo(() => {
    const normalizedSearch = normalizeSearchValue(search);
    const normalizedTecnicoFilter = normalizeSearchValue(tecnicoFilter);

    return groupedReports
      .filter((row) => {
        const report = row.report;
        const client = report.clienteId ? clientsById.get(report.clienteId) : null;
        const group = groupsById.get(report.grupoId);
        const participantNames = row.participantNames.map((name) => normalizeSearchValue(name));
        const searchableFields = [
          ...participantNames,
          normalizeSearchValue(client?.edificio),
          normalizeSearchValue(client?.nombre),
          normalizeSearchValue(group?.nombre),
          normalizeSearchValue(report.fecha),
          normalizeSearchValue(report.codigoRegistro),
          normalizeSearchValue(report.descripcion),
          normalizeSearchValue(report.especificacion),
        ];
        const matchSearch = !normalizedSearch || searchableFields.some((field) => field.includes(normalizedSearch));
        const matchTecnico = !normalizedTecnicoFilter || participantNames.some((name) => name.includes(normalizedTecnicoFilter));
        const matchDate = !dateFilter || report.fecha === dateFilter;
        const matchEstado = estadoFilter === "todos" || row.estadoAprobacionLider === estadoFilter;
        const matchGrupo = grupoFilter === "todos" || report.grupoId === grupoFilter;
        return matchSearch && matchTecnico && matchDate && matchEstado && matchGrupo;
      })
      .sort((a, b) => {
        const creationCompare = (b.report.fechaCreacion || "").localeCompare(a.report.fechaCreacion || "");
        if (creationCompare !== 0) return creationCompare;

        const dateCompare = (b.report.fecha || "").localeCompare(a.report.fecha || "");
        if (dateCompare !== 0) return dateCompare;

        return b.report.id.localeCompare(a.report.id);
      });
  }, [groupedReports, search, tecnicoFilter, dateFilter, estadoFilter, grupoFilter, clientsById, groupsById]);

  const filteredPreventivos = useMemo(
    () => filteredRows.filter((row) => row.tipo === "mantenimiento_preventivo"),
    [filteredRows]
  );
  const filteredVisitas = useMemo(
    () => filteredRows.filter((row) => row.tipo === "visita_tecnica"),
    [filteredRows]
  );
  const filteredRecorridos = useMemo(
    () => filteredRows.filter((row) => row.tipo === "recorrido"),
    [filteredRows]
  );
  const filteredGrupales = useMemo(
    () => filteredRows.filter((row) => row.tipo === "actividad_grupal"),
    [filteredRows]
  );

  const tabRows = useMemo(() => {
    if (activeTab === "visitas") return filteredVisitas;
    if (activeTab === "recorridos") return filteredRecorridos;
    if (activeTab === "grupales") return filteredGrupales;
    return filteredPreventivos;
  }, [activeTab, filteredGrupales, filteredPreventivos, filteredRecorridos, filteredVisitas]);

  const totalPages = Math.ceil(tabRows.length / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const currentRows = tabRows.slice(startIndex, endIndex);
  const visiblePages = Array.from({ length: totalPages }, (_, index) => index + 1).filter((page) => {
    if (totalPages <= 7) return true;
    if (page === 1 || page === totalPages) return true;
    return Math.abs(page - currentPage) <= 1;
  });

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [search, tecnicoFilter, dateFilter, estadoFilter, grupoFilter, activeTab, selectedPeriodId]);

  const totalReportes = groupedReports.length;
  const aprobados = groupedReports.filter((row) => row.estadoAprobacionLider === "aprobado").length;
  const pendientes = groupedReports.filter((row) => row.estadoAprobacionLider === "pendiente").length;
  const totalValor = groupedReports
    .filter((row) => row.estadoAprobacionLider === "aprobado")
    .reduce((sum, row) => sum + row.costoActividad, 0);

  const renderReportsTable = (sectionTitle: string, sectionDescription: string) => (
    <Card className="border-border/50 bg-card/80 backdrop-blur-sm">
      <CardHeader>
        <CardTitle className="text-lg text-foreground">{sectionTitle}</CardTitle>
        <p className="text-sm text-muted-foreground">{sectionDescription}</p>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow className="border-border/50 hover:bg-transparent">
              <TableHead>Fecha</TableHead>
              <TableHead>Registro</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Actividad</TableHead>
              <TableHead>Cliente / Proyecto</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead className="text-right">Valor real</TableHead>
              {(activeTab === "preventivos" || activeTab === "visitas") && (
                <TableHead className="text-right">Costo cliente</TableHead>
              )}
              <TableHead className="text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {currentRows.length === 0 ? (
              <TableRow className="border-border/50">
                <TableCell colSpan={activeTab === "preventivos" || activeTab === "visitas" ? 9 : 8} className="py-10 text-center text-sm text-muted-foreground">
                  No hay registros para esta sección con los filtros actuales.
                </TableCell>
              </TableRow>
            ) : currentRows.map((row) => {
              const report = row.report;
              const client = report.clienteId ? clientsById.get(report.clienteId) : null;
              const group = groupsById.get(report.grupoId);
              const leader = group ? usersById.get(group.liderId) : null;
              const tipo = getTipoConfig(String(row.tipo));
              const estado = estadoAprobacionConfig[row.estadoAprobacionLider];
              const TipoIcon = tipo.icon;
              const isDeleting = deletingReportId === report.id;
              const maintenancePricing = report.tipo === "mantenimiento_preventivo"
                ? getMaintenanceClientPricing(report, client, contracts)
                : null;
              const clientCost = report.tipo === "mantenimiento_preventivo"
                ? maintenancePricing?.total || 0
                : report.tipo === "visita_tecnica"
                  ? report.costoCliente ?? 0
                  : null;

              return (
                <TableRow
                  key={row.id}
                  data-testid={`approval-row-${row.id}`}
                  className={cn(
                    "border-border/50 hover:bg-secondary/30",
                    row.estadoAprobacionLider === "pendiente" && "bg-amber-500/3"
                  )}
                >
                  <TableCell className="text-sm text-foreground/80 whitespace-nowrap">{report.fecha}</TableCell>
                  <TableCell className="max-w-44 text-xs text-foreground/80 break-all">{getReportRegistrationCode(report)}</TableCell>
                  <TableCell>
                    <div className="flex flex-col items-start gap-1">
                      <Badge variant="outline" className={cn("text-[10px] gap-1", tipo.color)}>
                        <TipoIcon className="h-3 w-3" />
                        {tipo.label}
                      </Badge>
                      {report.tipo === "visita_tecnica" && (
                        <Badge variant="outline" className="text-[10px] bg-secondary text-muted-foreground border-border/50">
                          {getVisitCategoryLabel(report.tipoVisita)}
                        </Badge>
                      )}
                      {getEvidenceCountForReport(report) > 0 && (
                        <Badge variant="outline" className="text-[10px] bg-secondary text-muted-foreground border-border/50">
                          <ImageIcon className="mr-1 h-3 w-3" /> Evidencia
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="max-w-72">
                    <p className="text-sm font-medium text-foreground truncate">{report.descripcion}</p>
                    {report.especificacion && (
                      <p className="text-xs text-muted-foreground truncate">Especificación: {report.especificacion}</p>
                    )}
                    <p className="text-xs text-muted-foreground truncate">
                      {row.isShared
                        ? `${row.participantCount} técnicos: ${row.participantNames.join(", ")}`
                        : `Técnico: ${row.participantNames[0] || "Sin técnico"}`}
                    </p>
                  </TableCell>
                  <TableCell className="max-w-64">
                    <p className="text-sm text-foreground/80 truncate">
                      {client ? `${client.nombre} — ${client.edificio}` : group?.nombre || report.descripcion}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      Grupo: {group?.nombre || "Sin grupo"}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      Líder: {leader?.nombre} {leader?.apellido}
                    </p>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={cn("text-xs gap-1", estado.color)}>
                      <estado.icon className="h-3 w-3" />
                      {estado.label}
                    </Badge>
                    {row.tipo !== "recorrido" && (
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Se aprueba para todos los participantes ({row.participantCount})
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <p className="text-sm font-semibold text-gold">{formatCurrency(row.costoActividad)}</p>
                    {row.isShared && (
                      <p className="text-xs text-muted-foreground">Reparto editable en el modal</p>
                    )}
                  </TableCell>
                  {(activeTab === "preventivos" || activeTab === "visitas") && (
                    <TableCell className="text-right">
                      {clientCost != null ? (
                        <p className="text-sm font-semibold text-cyan-neon">{formatCurrency(clientCost)}</p>
                      ) : (
                        <span className="text-xs text-muted-foreground">No aplica</span>
                      )}
                      {report.tipo === "mantenimiento_preventivo" && maintenancePricing && (
                        <p className="text-[11px] text-muted-foreground">
                          {maintenancePricing.puertasPeatonales} peatonal{maintenancePricing.puertasPeatonales === 1 ? "" : "es"}
                          {maintenancePricing.puertasVehiculares > 0 ? ` · ${maintenancePricing.puertasVehiculares} vehicular${maintenancePricing.puertasVehiculares === 1 ? "" : "es"}` : ""}
                        </p>
                      )}
                    </TableCell>
                  )}
                  <TableCell>
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        data-testid={`approval-open-${row.id}`}
                        className="h-8 w-8 text-muted-foreground hover:text-foreground"
                        onClick={() => {
                          setSelectedReport(report);
                          setDetailOpen(true);
                        }}
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                      {row.estadoAprobacionLider === "pendiente" && (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-emerald-400"
                            onClick={() => handleApprove(report)}
                            disabled={processing || isDeleting}
                          >
                            {approvingReportId === report.id
                              ? <Loader2 className="h-4 w-4 animate-spin" />
                              : <CheckCircle2 className="h-4 w-4" />}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-red-400"
                            onClick={() => handleReject(report)}
                            disabled={processing || isDeleting}
                          >
                            <XCircle className="h-4 w-4" />
                          </Button>
                        </>
                      )}
                      {row.estadoAprobacionLider !== "pendiente" && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-cyan-neon"
                          onClick={() => handleReactivate(report)}
                          disabled={processing || isDeleting}
                        >
                          <RotateCcw className="h-4 w-4" />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:text-red-400"
                        onClick={() => handleDelete(report)}
                        disabled={processing || isDeleting}
                      >
                        {isDeleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>

        {totalPages > 1 && (
          <div className="overflow-x-auto border-t border-border/50 p-4">
            <Pagination className="justify-center min-w-max">
              <PaginationContent className="flex-nowrap">
                <PaginationItem>
                  <PaginationPrevious
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className={currentPage === 1 ? "pointer-events-none opacity-50" : "cursor-pointer"}
                  />
                </PaginationItem>
                {visiblePages.flatMap((page, index) => {
                  const items = [];

                  if (index > 0 && visiblePages[index] - visiblePages[index - 1] > 1) {
                    items.push(
                      <PaginationItem key={`ellipsis-${visiblePages[index - 1]}-${page}`}>
                        <PaginationEllipsis />
                      </PaginationItem>
                    );
                  }

                  items.push(
                    <PaginationItem key={page}>
                      <PaginationLink
                        onClick={() => setCurrentPage(page)}
                        isActive={currentPage === page}
                        className="cursor-pointer"
                      >
                        {page}
                      </PaginationLink>
                    </PaginationItem>
                  );

                  return items;
                })}
                <PaginationItem>
                  <PaginationNext
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className={currentPage === totalPages ? "pointer-events-none opacity-50" : "cursor-pointer"}
                  />
                </PaginationItem>
              </PaginationContent>
            </Pagination>
          </div>
        )}
      </CardContent>
    </Card>
  );

  if (loading) {
    return (
      <div>
        <AdminHeader title="Aprobaciones de Actividades" />
        <AdminPageLoader
          title="Cargando aprobaciones"
          message="Estamos preparando los informes pendientes y el historial de aprobación."
          statsCount={4}
          rows={6}
        />
      </div>
    );
  }

  return (
    <div>
      <AdminHeader title="Aprobaciones de Actividades" />
      {processingLabel && (
        <div
          className="fixed right-6 top-20 z-50 flex items-center gap-2 rounded-lg border border-gold/30 bg-card px-4 py-3 text-sm font-medium text-foreground shadow-xl"
          role="status"
          aria-live="polite"
        >
          <Loader2 className="h-4 w-4 animate-spin text-gold" />
          {processingLabel}
        </div>
      )}
      <div className="p-6 space-y-6">
        {reportsRefreshing && (
          <div className="flex items-center gap-2 rounded-lg border border-cyan-400/20 bg-cyan-400/5 px-4 py-2 text-sm text-cyan-200" role="status" aria-live="polite">
            <Loader2 className="h-4 w-4 animate-spin" />
            Actualizando informes del período...
          </div>
        )}
        {hasSelectedPeriod && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="border-border/50 bg-card/80">
              <CardContent className="p-4 flex items-center gap-3">
                <div className="rounded-lg bg-cyan-neon/10 p-2.5">
                  <FileText className="h-5 w-5 text-cyan-neon" />
                </div>
                <div>
                  <p className="text-xl font-bold text-foreground">{totalReportes}</p>
                  <p className="text-xs text-muted-foreground">Total Informes</p>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border/50 bg-card/80">
              <CardContent className="p-4 flex items-center gap-3">
                <div className="rounded-lg bg-emerald-500/10 p-2.5">
                  <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                </div>
                <div>
                  <p className="text-xl font-bold text-emerald-400">{aprobados}</p>
                  <p className="text-xs text-muted-foreground">Aprobados por Líder</p>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border/50 bg-card/80">
              <CardContent className="p-4 flex items-center gap-3">
                <div className="rounded-lg bg-amber-500/10 p-2.5">
                  <Clock className="h-5 w-5 text-amber-400" />
                </div>
                <div>
                  <p className="text-xl font-bold text-amber-400">{pendientes}</p>
                  <p className="text-xs text-muted-foreground">Pendientes Aprobación</p>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border/50 bg-card/80">
              <CardContent className="p-4 flex items-center gap-3">
                <div className="rounded-lg bg-gold/10 p-2.5">
                  <DollarSign className="h-5 w-5 text-gold" />
                </div>
                <div>
                  <p className="text-xl font-bold text-gold">{formatCurrency(totalValor)}</p>
                  <p className="text-xs text-muted-foreground">Valor Aprobado</p>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        <Card className="border-border/50 bg-card/80 backdrop-blur-sm">
          <CardContent className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">Costo default de visitas técnicas</p>
              <p className="text-xs text-muted-foreground">
                Este valor se asigna automáticamente a todas las visitas técnicas nuevas. Desde aquí puedes cambiar el default global y luego seguir ajustando casos puntuales en cada aprobación.
              </p>
            </div>
            <div className="flex w-full flex-col gap-2 sm:max-w-md sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <DollarSign className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gold" />
                <Input
                  type="number"
                  min="0"
                  value={defaultVisitCost}
                  onChange={(e) => setDefaultVisitCost(e.target.value)}
                  className={cn(
                    "pl-9 bg-secondary/50 border-border/50 text-gold font-semibold",
                    isDefaultVisitCostDirty && "border-gold/50 bg-gold/5"
                  )}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                className="gap-2 border-gold/30 text-gold hover:bg-gold/10 hover:text-gold"
                onClick={handleSaveDefaultVisitCost}
                disabled={!isDefaultVisitCostDirty || savingDefaultVisitCost || processing}
              >
                {savingDefaultVisitCost ? (
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-gold border-t-transparent" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                {savingDefaultVisitCost ? "Guardando..." : "Guardar default"}
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="flex items-center gap-3 flex-wrap">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Buscar por código, cliente, grupo, descripción o fecha..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              disabled={!hasSelectedPeriod}
              className="pl-10 bg-secondary/50 border-border/50"
            />
          </div>
          <Select value={selectedPeriodId || undefined} onValueChange={handlePeriodChange}>
            <SelectTrigger className="w-56 bg-secondary/50 border-border/50">
              <SelectValue placeholder="Último período" />
            </SelectTrigger>
            <SelectContent className="bg-card border-border">
              <SelectItem value={ALL_PERIODS_VALUE}>Todos los períodos</SelectItem>
              {periods.map((period) => (
                <SelectItem key={period.id} value={period.id}>
                  {formatPeriodLabel(period)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            placeholder="Filtrar por técnico"
            value={tecnicoFilter}
            onChange={(e) => setTecnicoFilter(e.target.value)}
            disabled={!hasSelectedPeriod}
            className="w-52 bg-secondary/50 border-border/50"
          />
          <Input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            disabled={!hasSelectedPeriod}
            className="w-44 bg-secondary/50 border-border/50"
          />
          <Select value={estadoFilter} onValueChange={setEstadoFilter} disabled={!hasSelectedPeriod}>
            <SelectTrigger className="w-44 bg-secondary/50 border-border/50">
              <SelectValue placeholder="Estado" />
            </SelectTrigger>
            <SelectContent className="bg-card border-border">
              <SelectItem value="todos">Todos</SelectItem>
              <SelectItem value="pendiente">Pendiente</SelectItem>
              <SelectItem value="aprobado">Aprobado</SelectItem>
              <SelectItem value="rechazado">Rechazado</SelectItem>
            </SelectContent>
          </Select>
          <Select value={grupoFilter} onValueChange={setGrupoFilter} disabled={!hasSelectedPeriod}>
            <SelectTrigger className="w-44 bg-secondary/50 border-border/50">
              <SelectValue placeholder="Grupo" />
            </SelectTrigger>
            <SelectContent className="bg-card border-border">
              <SelectItem value="todos">Todos los grupos</SelectItem>
              {groups.map((g) => (
                <SelectItem key={g.id} value={g.id}>{g.nombre}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Badge variant="outline" className="border-gold/30 bg-gold/10 text-gold">
            {selectedPeriod
              ? `Período actual: ${formatPeriodLabel(selectedPeriod)}`
              : selectedPeriodId === ALL_PERIODS_VALUE
                ? "Todos los períodos"
                : periods.length > 0
                  ? "Selecciona un período"
                  : "No hay períodos disponibles"}
          </Badge>
        </div>

        {hasSelectedPeriod ? (
          <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
            <TabsList className="bg-secondary/50 border border-border/50">
              <TabsTrigger value="preventivos" className="data-[state=active]:bg-gold/10 data-[state=active]:text-gold">
                <Wrench className="mr-2 h-4 w-4" />
                Mant. Preventivo
                <Badge className="ml-1.5 border-0 bg-blue-500/20 px-1.5 text-[10px] text-blue-400">{preventivos.length}</Badge>
              </TabsTrigger>
              <TabsTrigger value="visitas" className="data-[state=active]:bg-gold/10 data-[state=active]:text-gold">
                <ClipboardCheck className="mr-2 h-4 w-4" />
                Visita Técnica
                <Badge className="ml-1.5 border-0 bg-cyan-neon/20 px-1.5 text-[10px] text-cyan-neon">{visitas.length}</Badge>
              </TabsTrigger>
              <TabsTrigger value="recorridos" className="data-[state=active]:bg-gold/10 data-[state=active]:text-gold">
                <Route className="mr-2 h-4 w-4" />
                Recorrido
                <Badge className="ml-1.5 border-0 bg-emerald-500/20 px-1.5 text-[10px] text-emerald-400">{recorridos.length}</Badge>
              </TabsTrigger>
              <TabsTrigger value="grupales" className="data-[state=active]:bg-gold/10 data-[state=active]:text-gold">
                <Users className="mr-2 h-4 w-4" />
                Act. Grupal
                <Badge className="ml-1.5 border-0 bg-purple-500/20 px-1.5 text-[10px] text-purple-400">{grupales.length}</Badge>
              </TabsTrigger>
            </TabsList>

            <TabsContent value="preventivos">
              {renderReportsTable(
                "Aprobaciones de Mantenimiento Preventivo",
                "Informes preventivos pendientes, aprobados o rechazados por líder. Desde aquí puedes validar el valor final y procesar la decisión administrativa."
              )}
            </TabsContent>

            <TabsContent value="visitas">
              {renderReportsTable(
                "Aprobaciones de Visitas Técnicas",
                "Visitas técnicas registradas desde operación. Aquí puedes revisar el contraste entre default y valor reportado antes de aprobar o rechazar."
              )}
            </TabsContent>

            <TabsContent value="recorridos">
              {renderReportsTable(
                "Aprobaciones de Recorridos",
                "Recorridos reportados por el equipo con su modalidad y costo administrable para aprobación por líder."
              )}
            </TabsContent>

            <TabsContent value="grupales">
              {renderReportsTable(
                "Aprobaciones de Actividades Grupales",
                "Actividades grupales consolidadas por actividad. Desde el detalle puedes ajustar el reparto por técnico y aprobar todo el trabajo en una sola acción."
              )}
            </TabsContent>
          </Tabs>
        ) : (
          <Card className="border-border/50 bg-card/80">
            <CardContent className="p-8 text-center text-sm text-muted-foreground">
              {periods.length > 0
                ? "Selecciona un período para ver las aprobaciones."
                : "No hay períodos disponibles para mostrar aprobaciones."}
            </CardContent>
          </Card>
        )}
      </div>

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent data-testid="approval-detail-dialog" className="bg-card border-border sm:max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-foreground">Detalle del Informe</DialogTitle>
          </DialogHeader>
          {selectedReport && (() => {
            const modalReports = usesSharedBasePricing(selectedReport) ? getSharedReportsForReport(selectedReport) : [selectedReport];
            const modalParticipantReports = Array.from(
              modalReports.reduce((map, report) => {
                const current = map.get(report.tecnicoId);
                if (!current || getEvidenceCountForReport(report) > getEvidenceCountForReport(current)) {
                  map.set(report.tecnicoId, report);
                }
                return map;
              }, new Map<string, ActivityReport>()).values()
            );
            const modalStatus: ActivityReport["estadoAprobacionLider"] = modalReports.some((item) => item.estadoAprobacionLider === "pendiente")
              ? "pendiente"
              : modalReports.some((item) => item.estadoAprobacionLider === "rechazado")
                ? "rechazado"
                : "aprobado";
            const tech = usersById.get(selectedReport.tecnicoId);
            const leader = usersById.get(selectedReport.liderGrupoId);
            const group = groupsById.get(selectedReport.grupoId);
            const client = selectedReport.clienteId
              ? clientsById.get(selectedReport.clienteId)
              : null;
            const maintenancePricing = selectedReport.tipo === "mantenimiento_preventivo"
              ? getMaintenanceClientPricing(selectedReport, client, contracts)
              : null;
            const tipo = getTipoConfig(String(selectedReport.tipo));
            const normalizedModalStatus: ActivityReport["estadoAprobacionLider"] = (new Set(modalReports.map((item) => item.estadoAprobacionLider))).size > 1
              ? "pendiente"
              : modalStatus;
            const estado = estadoAprobacionConfig[normalizedModalStatus];
            const isSharedPricing = usesSharedBasePricing(selectedReport);
            const defaultCost = getDefaultCostForReport(selectedReport);
            const groupActivityReferenceValue = selectedReport.tipo === "actividad_grupal"
              ? (() => {
                const explicitBase = modalReports.find((item) => item.valorActividadBaseGlobal != null)?.valorActividadBaseGlobal;
                if (explicitBase != null) {
                  return Number(explicitBase ?? 0) || 0;
                }

                const participantDefaultsTotal = modalReports.reduce(
                  (sum, item) => sum + (Number(item.costoActividadDefault ?? 0) || 0),
                  0
                );

                return participantDefaultsTotal > 0
                  ? participantDefaultsTotal
                  : getActivityTotalForReport(selectedReport);
              })()
              : getComparisonReferenceValue(selectedReport, defaultCost);
            const comparisonReferenceValue = groupActivityReferenceValue;
            const modalSuggestedValue = getSuggestedValueForReports(modalReports);
            const modalSuggestionReason = getSuggestionReasonForReports(modalReports);
            const comparisonCurrentValue = modalSuggestedValue ?? getComparisonCurrentValue(selectedReport);
            const comparisonCurrentLabel = modalSuggestedValue != null
              ? (isSharedPricing ? "Base sugerida" : "Valor sugerido")
              : getComparisonCurrentLabel(selectedReport);
            const hasTechnicianChange = modalSuggestedValue != null || shouldShowValueChange(selectedReport, comparisonReferenceValue, comparisonCurrentValue);
            const costDelta = comparisonCurrentValue - comparisonReferenceValue;
            const isDeleting = deletingReportId === selectedReport.id;
            const isConsolidatedMaintenance = selectedReport.tipo === "mantenimiento_preventivo" && modalParticipantReports.length > 1;

            return (
              <div className="space-y-5">
                <div className="flex items-center gap-3">
                  <Badge variant="outline" className={cn("text-xs gap-1", tipo.color)}>
                    <tipo.icon className="h-3.5 w-3.5" />
                    {tipo.label}
                  </Badge>
                  {selectedReport.tipo === "visita_tecnica" && (
                    <Badge variant="outline" className="text-xs bg-secondary text-muted-foreground border-border/50">
                      Categoría: {getVisitCategoryLabel(selectedReport.tipoVisita)}
                    </Badge>
                  )}
                  <Badge variant="outline" className={cn("text-xs gap-1", estado.color)}>
                    <estado.icon className="h-3.5 w-3.5" />
                    {estado.label}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">Código de registro</p>
                    <p className="text-sm font-medium text-foreground break-all">{getReportRegistrationCode(selectedReport)}</p>
                  </div>
                  {!isSharedPricing && (
                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground">Técnico</p>
                      <p className="text-sm font-medium text-foreground">{tech?.nombre} {tech?.apellido}</p>
                    </div>
                  )}
                  {isSharedPricing && (
                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground">Actividad compartida</p>
                      <p className="text-sm font-medium text-foreground">{sharedParticipantDrafts.length} técnicos involucrados</p>
                    </div>
                  )}
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">Líder de Grupo</p>
                    <p className="text-sm font-medium text-foreground">{leader?.nombre} {leader?.apellido}</p>
                    {leader?.esSupervisor && (
                      <Badge variant="outline" className="text-[10px] bg-purple-500/10 text-purple-400 border-purple-500/20">
                        <ShieldCheck className="h-3 w-3 mr-0.5" />
                        Supervisor
                      </Badge>
                    )}
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">Grupo</p>
                    <p className="text-sm font-medium text-foreground">{group?.nombre}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">Fecha</p>
                    <p className="text-sm font-medium text-foreground">{selectedReport.fecha}</p>
                  </div>
                  {client && (
                    <div className="space-y-1 col-span-2">
                      <p className="text-xs text-muted-foreground">Cliente</p>
                      <p className="text-sm font-medium text-foreground">{client.nombre} — {client.edificio}</p>
                    </div>
                  )}
                </div>

                {(selectedReport.tipo === "mantenimiento_preventivo" || selectedReport.tipo === "visita_tecnica") && (
                  <div className="rounded-lg border border-cyan-neon/20 bg-cyan-neon/5 p-4 space-y-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-cyan-neon">Costo cliente</p>
                      <p className="text-xs text-muted-foreground">
                        {selectedReport.tipo === "mantenimiento_preventivo"
                          ? "Valor que se cobra al cliente según el contrato y las puertas registradas. Los valores por puerta y el total anual se configuran en Contratos; no son tarifas fijas del sistema."
                          : "Valor que se cobrará al cliente por esta visita técnica."}
                      </p>
                    </div>

                    {selectedReport.tipo === "mantenimiento_preventivo" && maintenancePricing ? (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="rounded-lg border border-border/50 bg-background/40 p-3">
                          <p className="text-xs text-muted-foreground">Puertas del mantenimiento</p>
                          <p className="text-sm font-medium text-foreground">
                            {maintenancePricing.puertasPeatonales} puerta{maintenancePricing.puertasPeatonales === 1 ? "" : "s"} peatonal{maintenancePricing.puertasPeatonales === 1 ? "" : "es"}
                            {maintenancePricing.puertasVehiculares > 0
                              ? ` y ${maintenancePricing.puertasVehiculares} puerta${maintenancePricing.puertasVehiculares === 1 ? "" : "s"} vehicular${maintenancePricing.puertasVehiculares === 1 ? "" : "es"}`
                              : ""}
                          </p>
                          <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                            {maintenancePricing.puertasPeatonales > 0 && (
                              <p>{maintenancePricing.puertasPeatonales} peatonal{maintenancePricing.puertasPeatonales === 1 ? "" : "es"} × {formatCurrency(maintenancePricing.valorPuertaPeatonal)} = {formatCurrency(maintenancePricing.subtotalPeatonales)}</p>
                            )}
                            {maintenancePricing.puertasVehiculares > 0 && (
                              <p>{maintenancePricing.puertasVehiculares} vehicular{maintenancePricing.puertasVehiculares === 1 ? "" : "es"} × {formatCurrency(maintenancePricing.valorPuertaVehicular)} = {formatCurrency(maintenancePricing.subtotalVehiculares)}</p>
                            )}
                          </div>
                        </div>
                        <div className="rounded-lg border border-cyan-neon/20 bg-background/40 p-3">
                          <p className="text-xs text-muted-foreground">Total a cobrar por este mantenimiento</p>
                          <p className="text-xl font-bold text-cyan-neon">{formatCurrency(maintenancePricing.total)}</p>
                          {maintenancePricing.contract && (
                            <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                              <p>Contrato {maintenancePricing.contract.anio}</p>
                              <p>{formatCurrency(maintenancePricing.total)} por mantenimiento · {maintenancePricing.cantidadMantenimientos} mantenimiento{maintenancePricing.cantidadMantenimientos === 1 ? "" : "s"} al año</p>
                              <p className="font-semibold text-cyan-neon">Total anual del contrato: {formatCurrency(maintenancePricing.totalAnual)}</p>
                            </div>
                          )}
                        </div>
                      </div>
                    ) : selectedReport.tipo === "visita_tecnica" ? (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                        <div className="relative">
                          <DollarSign className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-cyan-neon" />
                          <Input
                            data-testid="approval-client-cost-input"
                            type="number"
                            min="0"
                            value={editableClientCost}
                            onChange={(event) => setEditableClientCost(event.target.value)}
                            className={cn(
                              "pl-9 bg-background/70 border-cyan-neon/30 text-cyan-neon font-semibold",
                              (editableClientCost.trim() ? Number(editableClientCost) : 0) !== (selectedReport.costoCliente ?? 0)
                                && "border-cyan-neon shadow-[0_0_0_1px_rgba(34,211,238,0.25)]"
                            )}
                          />
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          data-testid="approval-save-client-cost"
                          className="gap-2 border-cyan-neon/30 text-cyan-neon hover:bg-cyan-neon/10 hover:text-cyan-neon"
                          onClick={handleSaveClientCost}
                          disabled={savingClientCost || (editableClientCost.trim() ? Number(editableClientCost) : 0) === (selectedReport.costoCliente ?? 0)}
                        >
                          {savingClientCost ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                          {savingClientCost ? "Guardando..." : "Guardar costo cliente"}
                        </Button>
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">No hay contrato asociado para calcular el costo cliente.</p>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">Descripción</p>
                  <p className="text-sm text-foreground/80 bg-secondary/30 rounded-lg p-3 border border-border/50">
                     {selectedReport.descripcion}
                  </p>
                </div>

                {isConsolidatedMaintenance && (
                  <div
                    data-testid="approval-consolidated-maintenance-details"
                    className="rounded-lg border border-blue-400/25 bg-blue-400/5 p-4 space-y-4"
                  >
                    <div>
                      <p className="text-sm font-semibold text-foreground">Entregas consolidadas del mantenimiento</p>
                      <p className="text-xs text-muted-foreground">
                        Este es un solo mantenimiento. Cada técnico conserva su entrega independiente y aquí se muestran juntas todas las evidencias registradas.
                      </p>
                    </div>

                    <div className="space-y-3">
                      {modalParticipantReports.map((participantReport) => {
                        const participantTech = usersById.get(participantReport.tecnicoId);
                        const participantApproval = estadoAprobacionConfig[participantReport.estadoAprobacionLider];
                        const participantDetail = getReportServiceDetail(participantReport);
                        const participantObservations = getDisplayReportObservations(participantReport);
                        const participantPhotos = [
                          ...(participantReport.fotosAntes || []),
                          ...(participantReport.fotosDespues || []),
                        ];

                        return (
                          <div key={participantReport.id} className="rounded-lg border border-border/50 bg-background/40 p-4 space-y-3">
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                              <div>
                                <p className="text-sm font-semibold text-foreground">
                                  {getParticipantName(participantReport.tecnicoId)}
                                </p>
                                {participantTech?.email && (
                                  <p className="text-xs text-muted-foreground break-all">{participantTech.email}</p>
                                )}
                              </div>
                              <Badge variant="outline" className={cn("text-xs gap-1", participantApproval.color)}>
                                <participantApproval.icon className="h-3 w-3" />
                                {participantApproval.label}
                              </Badge>
                            </div>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <div className="rounded-md border border-border/50 bg-secondary/20 p-3">
                                <p className="text-xs text-muted-foreground">Actividades realizadas</p>
                                <p className="mt-1 text-sm text-foreground whitespace-pre-wrap">
                                  {participantDetail || "Sin actividades registradas."}
                                </p>
                              </div>
                              <div className="rounded-md border border-border/50 bg-secondary/20 p-3">
                                <p className="text-xs text-muted-foreground">Observaciones</p>
                                <p className="mt-1 text-sm text-foreground whitespace-pre-wrap">
                                  {participantObservations || "Sin observaciones registradas."}
                                </p>
                              </div>
                            </div>

                            {participantReport.especificacion && (
                              <div className="rounded-md border border-border/50 bg-secondary/20 p-3">
                                <p className="text-xs text-muted-foreground">Especificación reportada</p>
                                <p className="mt-1 text-sm text-foreground whitespace-pre-wrap">{participantReport.especificacion}</p>
                              </div>
                            )}

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                              <div className="rounded-md border border-border/50 bg-secondary/20 p-3">
                                <p className="text-xs text-muted-foreground">Receptor</p>
                                <p className="mt-1 text-sm text-foreground">
                                  {participantReport.datosReceptor?.nombre || "No registrado"}
                                </p>
                                {participantReport.datosReceptor?.cargo && (
                                  <p className="text-xs text-muted-foreground">{participantReport.datosReceptor.cargo}</p>
                                )}
                              </div>
                              <div className="rounded-md border border-border/50 bg-secondary/20 p-3">
                                <p className="text-xs text-muted-foreground">Bitácora</p>
                                <p className="mt-1 text-sm font-medium text-foreground">
                                  {participantReport.bitacora ? "Registrada" : "No registrada"}
                                </p>
                              </div>
                              <div className="rounded-md border border-border/50 bg-secondary/20 p-3">
                                <p className="text-xs text-muted-foreground">Firma</p>
                                <p className="mt-1 text-sm font-medium text-foreground">
                                  {participantReport.firmaReceptor || participantReport.firmado ? "Registrada" : "No registrada"}
                                </p>
                              </div>
                            </div>

                            {(participantPhotos.length > 0 || participantReport.fotoBitacora || participantReport.firmaReceptor) && (
                              <div className="space-y-3">
                                <p className="text-xs font-semibold uppercase tracking-wide text-foreground/70">
                                  Evidencias de {getParticipantName(participantReport.tecnicoId)}
                                </p>
                                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                  {participantReport.fotosAntes && participantReport.fotosAntes.length > 0 && (
                                    <div className="space-y-2">
                                      <p className="text-xs text-muted-foreground">Fotos antes ({participantReport.fotosAntes.length})</p>
                                      <div className="grid grid-cols-2 gap-2">
                                        {participantReport.fotosAntes.map((url, index) => (
                                          <a key={`${participantReport.id}-antes-${index}`} href={url} target="_blank" rel="noreferrer" className="block aspect-square overflow-hidden rounded-md border border-border/50 bg-secondary/30">
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img src={url} alt={`Antes ${index + 1} de ${getParticipantName(participantReport.tecnicoId)}`} className="h-full w-full object-cover" />
                                          </a>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                  {participantReport.fotosDespues && participantReport.fotosDespues.length > 0 && (
                                    <div className="space-y-2">
                                      <p className="text-xs text-muted-foreground">Fotos después ({participantReport.fotosDespues.length})</p>
                                      <div className="grid grid-cols-2 gap-2">
                                        {participantReport.fotosDespues.map((url, index) => (
                                          <a key={`${participantReport.id}-despues-${index}`} href={url} target="_blank" rel="noreferrer" className="block aspect-square overflow-hidden rounded-md border border-border/50 bg-secondary/30">
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img src={url} alt={`Después ${index + 1} de ${getParticipantName(participantReport.tecnicoId)}`} className="h-full w-full object-cover" />
                                          </a>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                  {participantReport.fotoBitacora && (
                                    <div className="space-y-2">
                                      <p className="text-xs text-muted-foreground">Foto de bitácora</p>
                                      <a href={participantReport.fotoBitacora} target="_blank" rel="noreferrer" className="block aspect-square overflow-hidden rounded-md border border-border/50 bg-secondary/30">
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img src={participantReport.fotoBitacora} alt={`Bitácora de ${getParticipantName(participantReport.tecnicoId)}`} className="h-full w-full object-cover" />
                                      </a>
                                    </div>
                                  )}
                                </div>
                                {participantReport.firmaReceptor && (
                                  <a href={participantReport.firmaReceptor} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-xs text-cyan-neon hover:underline">
                                    <PenLine className="h-3.5 w-3.5" />
                                    Ver firma de {getParticipantName(participantReport.tecnicoId)}
                                  </a>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {!isConsolidatedMaintenance && getReportServiceDetail(selectedReport) && (
                  <div className="space-y-2">
                    <p className="text-xs text-muted-foreground">Actividades realizadas</p>
                    <p className="text-sm text-foreground/80 bg-secondary/30 rounded-lg p-3 border border-border/50 whitespace-pre-wrap">
                      {getReportServiceDetail(selectedReport)}
                    </p>
                  </div>
                )}

                {!isConsolidatedMaintenance && selectedReport.especificacion && (
                  <div className="space-y-2">
                    <p className="text-xs text-muted-foreground">Especificación</p>
                    <p className="text-sm text-foreground/80 bg-secondary/30 rounded-lg p-3 border border-border/50">
                      {selectedReport.especificacion}
                    </p>
                  </div>
                )}

                {!isConsolidatedMaintenance && getDisplayReportObservations(selectedReport) && (
                  <div className="space-y-2">
                    <p className="text-xs text-muted-foreground">Observaciones</p>
                    <p className="text-sm text-foreground/80 bg-secondary/30 rounded-lg p-3 border border-border/50 whitespace-pre-wrap">
                      {getDisplayReportObservations(selectedReport)}
                    </p>
                  </div>
                )}

                {selectedReport.tipo === "actividad_grupal" && (
                  <div className="space-y-3">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-purple-400">Foto de evidencia</p>
                        <p className="text-xs text-muted-foreground">Adjunta la evidencia visual del trabajo para esta actividad grupal.</p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        className="gap-2 border-purple-500/30 text-purple-300 hover:bg-purple-500/10 hover:text-purple-200"
                        onClick={() => evidenceInputRef.current?.click()}
                        disabled={uploadingEvidence || processing}
                      >
                        {uploadingEvidence ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                        {uploadingEvidence ? "Guardando..." : selectedReport.fotoEvidencia ? "Reemplazar foto" : "Cargar foto"}
                      </Button>
                      <input
                        ref={evidenceInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleGroupEvidenceUpload}
                      />
                    </div>
                    <div className="rounded-lg border border-border/50 bg-secondary/20 p-3">
                      {selectedReport.fotoEvidencia ? (
                        <a
                          href={selectedReport.fotoEvidencia}
                          target="_blank"
                          rel="noreferrer"
                          className="block max-w-md overflow-hidden rounded-md border border-border/50 bg-secondary/20"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={selectedReport.fotoEvidencia} alt="Foto de evidencia de actividad grupal" className="h-full w-full object-cover" />
                        </a>
                      ) : (
                        <p className="text-sm text-muted-foreground">No hay foto de evidencia registrada.</p>
                      )}
                    </div>
                    {evidenceUploadMessage && (
                      <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs font-medium text-emerald-400">
                        {evidenceUploadMessage}
                      </div>
                    )}
                  </div>
                )}

                {!isConsolidatedMaintenance && (selectedReport.tipo === "mantenimiento_preventivo" || selectedReport.tipo === "visita_tecnica") && (
                  <div className="space-y-3">
                    <p className={cn("text-xs font-semibold uppercase tracking-wide", selectedReport.tipo === "visita_tecnica" ? "text-cyan-neon" : "text-blue-400")}>
                      Datos {selectedReport.tipo === "visita_tecnica" ? "Visita Técnica" : "Mantenimiento Preventivo"}
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      {selectedReport.tipo === "visita_tecnica" && (
                        <div className="rounded-lg border border-border/50 bg-secondary/20 p-3">
                          <p className="text-xs text-muted-foreground">Categoría</p>
                          <p className="text-sm font-medium text-foreground">{getVisitCategoryLabel(selectedReport.tipoVisita)}</p>
                        </div>
                      )}
                      {selectedReport.datosReceptor && (
                        <div className="col-span-2 rounded-lg border border-border/50 bg-secondary/20 p-3">
                          <p className="text-xs text-muted-foreground mb-1">Receptor del Mantenimiento</p>
                          <div className="flex items-center gap-2">
                            <PenLine className="h-4 w-4 text-gold" />
                            <div>
                              <p className="text-sm font-medium text-foreground">{selectedReport.datosReceptor.nombre}</p>
                              <p className="text-xs text-muted-foreground">
                                {selectedReport.datosReceptor.cedula ? `CC: ${selectedReport.datosReceptor.cedula}` : ""}
                                {selectedReport.datosReceptor.cedula && selectedReport.datosReceptor.cargo ? " · " : ""}
                                {selectedReport.datosReceptor.cargo}
                              </p>
                            </div>
                          </div>
                        </div>
                      )}
                      <div className="rounded-lg border border-border/50 bg-secondary/20 p-3">
                        <p className="text-xs text-muted-foreground">Bitácora</p>
                        <p className="text-sm font-medium text-foreground">
                          {selectedReport.bitacora ? "Sí — Foto adjunta" : "No"}
                        </p>
                      </div>
                      <div className="rounded-lg border border-border/50 bg-secondary/20 p-3">
                        <p className="text-xs text-muted-foreground">Firma receptor</p>
                        <p className="text-sm font-medium text-foreground">
                          {selectedReport.firmaReceptor || selectedReport.firmado ? "Sí — Firma confirmada" : "No registrada"}
                        </p>
                      </div>
                    </div>
                    {(selectedReport.fotosAntes?.length || selectedReport.fotosDespues?.length) ? (
                      <>
                        <p className="text-xs font-semibold text-foreground/70 uppercase tracking-wide mt-2">Evidencia Fotográfica</p>
                        <div className="grid grid-cols-2 gap-4">
                          {selectedReport.fotosAntes && selectedReport.fotosAntes.length > 0 && (
                            <div className="space-y-2">
                              <p className="text-xs text-muted-foreground">Antes ({selectedReport.fotosAntes.length})</p>
                              <div className="grid grid-cols-2 gap-2">
                                {selectedReport.fotosAntes.map((url, i) => (
                                  <div key={`antes-${i}`} className="aspect-square rounded-md overflow-hidden bg-secondary/30 border border-border/50 relative group">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={url} alt={`Antes ${i + 1}`} className="object-cover w-full h-full" />
                                    <a href={url} target="_blank" rel="noreferrer" className="absolute inset-0 bg-background/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                      <Eye className="h-5 w-5 text-foreground" />
                                    </a>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                          {selectedReport.fotosDespues && selectedReport.fotosDespues.length > 0 && (
                            <div className="space-y-2">
                              <p className="text-xs text-muted-foreground">Después ({selectedReport.fotosDespues.length})</p>
                              <div className="grid grid-cols-2 gap-2">
                                {selectedReport.fotosDespues.map((url, i) => (
                                  <div key={`despues-${i}`} className="aspect-square rounded-md overflow-hidden bg-secondary/30 border border-border/50 relative group">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={url} alt={`Después ${i + 1}`} className="object-cover w-full h-full" />
                                    <a href={url} target="_blank" rel="noreferrer" className="absolute inset-0 bg-background/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                      <Eye className="h-5 w-5 text-foreground" />
                                    </a>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </>
                    ) : null}
                  </div>
                )}

                {selectedReport.tipo === "recorrido" && (
                  <div className="space-y-3">
                    <p className="text-xs font-semibold text-emerald-400 uppercase tracking-wide">Datos del Recorrido</p>
                    <div className="rounded-lg border border-border/50 bg-secondary/20 p-4 space-y-3">
                      <div className="flex items-start gap-3">
                        <MapPin className="h-4 w-4 text-emerald-400 mt-0.5 shrink-0" />
                        <div>
                          <p className="text-xs text-muted-foreground">Punto de Partida</p>
                          <p className="text-sm text-foreground">{selectedReport.puntoPartida}</p>
                        </div>
                      </div>
                      <div className="flex items-start gap-3">
                        <MapPin className="h-4 w-4 text-gold mt-0.5 shrink-0" />
                        <div>
                          <p className="text-xs text-muted-foreground">Punto de Llegada</p>
                          <p className="text-sm text-foreground">{selectedReport.puntoLlegada}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 pt-2 border-t border-border/30">
                        <Badge
                          variant="outline"
                          className={cn(
                            "text-xs",
                            selectedReport.tipoRecorrido === "con_herramienta"
                              ? "bg-amber-500/10 text-amber-400 border-amber-500/20"
                              : "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                          )}
                        >
                          {selectedReport.tipoRecorrido === "con_herramienta" ? (
                            <><Package className="h-3 w-3 mr-1" />Con Herramienta</>
                          ) : (
                            <><Route className="h-3 w-3 mr-1" />Normal</>
                          )}
                        </Badge>
                        {selectedReport.fotoHerramienta && (
                          <span className="text-xs text-muted-foreground flex items-center gap-1">
                            <ImageIcon className="h-3 w-3" /> Foto herramienta adjunta
                          </span>
                        )}
                      </div>
                      {selectedReport.fotoHerramienta && (
                        <a
                          href={selectedReport.fotoHerramienta}
                          target="_blank"
                          rel="noreferrer"
                          className="group relative block aspect-video max-w-md overflow-hidden rounded-md border border-border/50 bg-secondary/30"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={selectedReport.fotoHerramienta}
                            alt="Foto de la herramienta utilizada en el recorrido"
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute inset-0 flex items-center justify-center bg-background/50 opacity-0 transition-opacity group-hover:opacity-100">
                            <Eye className="h-5 w-5 text-foreground" />
                          </span>
                        </a>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between rounded-lg border border-gold/20 bg-gold/5 p-4">
                  <div className="flex-1">
                    <p className="text-xs text-muted-foreground">{isSharedPricing ? "Valor real de la actividad" : "Valor real de la actividad"}</p>
                    <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                      <div className="relative w-full max-w-xs">
                        <DollarSign className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gold" />
                        <Input
                          data-testid="approval-cost-input"
                          type="number"
                          min="0"
                          value={editableCost}
                          onChange={(e) => handleEditableCostChange(e.target.value)}
                          className={cn(
                            "pl-9 bg-background/70 border-gold/20 text-gold font-semibold",
                            isCostDirty && "border-gold shadow-[0_0_0_1px_rgba(234,179,8,0.25)]"
                          )}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        data-testid="approval-save-value"
                        className="gap-2 border-gold/30 text-gold hover:bg-gold/10 hover:text-gold"
                        onClick={handleSaveCost}
                        disabled={(!(isCostDirty || isSharedParticipantDraftDirty)) || savingCost || processing}
                      >
                        {savingCost ? (
                          <div className="h-4 w-4 animate-spin rounded-full border-2 border-gold border-t-transparent" />
                        ) : (
                          <Save className="h-4 w-4" />
                        )}
                        {savingCost ? "Guardando..." : "Guardar valor real"}
                      </Button>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {isSharedPricing
                        ? "Aprueba la actividad completa. Aquí puedes ajustar cuánto recibe cada técnico y el porcentaje que le corresponde antes de guardar o aprobar."
                        : "La sugerencia enviada desde la app es solo informativa. Solo administración cambia el valor real aplicado."}
                    </p>
                    {saveSuccessMessage && (
                      <div className="mt-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs font-medium text-emerald-400">
                        <div data-testid="approval-save-success">{saveSuccessMessage}</div>
                      </div>
                    )}
                    {isSharedPricing && (
                      <div className="mt-3 space-y-3">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <div className="rounded-lg border border-border/50 bg-secondary/20 p-3">
                            <p className="text-xs text-muted-foreground">
                              {selectedReport.tipo === "actividad_grupal" ? "Base real registrada" : "Valor real registrado"}
                            </p>
                            <p className="text-sm font-semibold text-foreground">{formatCurrency(comparisonReferenceValue)}</p>
                          </div>
                          <div className="rounded-lg border border-border/50 bg-secondary/20 p-3">
                            <p className="text-xs text-muted-foreground">
                              {modalSuggestedValue != null
                                ? (selectedReport.tipo === "actividad_grupal" ? "Base sugerida actual" : "Valor sugerido actual")
                                : (selectedReport.tipo === "actividad_grupal" ? "Base real aplicada" : "Valor real aplicado")}
                            </p>
                            <p className="text-sm font-semibold text-gold">{formatCurrency(comparisonCurrentValue)}</p>
                          </div>
                          <div className="rounded-lg border border-border/50 bg-secondary/20 p-3">
                            <p className="text-xs text-muted-foreground">Participantes</p>
                            <p className="text-sm font-semibold text-foreground">{sharedParticipantsDraftSummary.participants.length}</p>
                            <p className="text-xs text-muted-foreground">
                              Se aprueba para todos los participantes ({sharedParticipantsDraftSummary.participants.length})
                            </p>
                          </div>
                        </div>
                        <div className="rounded-lg border border-border/50 bg-secondary/20 p-3">
                          <div className="mb-3 flex items-center justify-between gap-3">
                            <div>
                              <p className="text-sm font-semibold text-foreground">Reparto por técnico</p>
                              <p className="text-xs text-muted-foreground">Puedes editar el porcentaje y el valor de cada técnico, incluso si el otro aún no ha enviado su reporte. Para guardar, el total debe completar 100%.</p>
                            </div>
                            <Badge variant="outline" className="border-gold/20 bg-gold/10 text-gold">
                              Base: {formatCurrency(costDraft)}
                            </Badge>
                          </div>
                          <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div className="rounded-lg border border-border/50 bg-background/40 p-3">
                              <p className="text-xs text-muted-foreground">Total reparto</p>
                              <p className={cn("text-sm font-semibold", sharedParticipantsDraftSummary.isAmountBalanced ? "text-emerald-400" : "text-red-400")}>
                                {formatCurrency(sharedParticipantsDraftSummary.totalAmount)}
                              </p>
                            </div>
                            <div className="rounded-lg border border-border/50 bg-background/40 p-3">
                              <p className="text-xs text-muted-foreground">Total porcentaje</p>
                              <p className={cn("text-sm font-semibold", sharedParticipantsDraftSummary.isPercentageBalanced ? "text-emerald-400" : "text-red-400")}>
                                {formatRoundedPercentage(sharedParticipantsDraftSummary.totalPercentage)}
                              </p>
                            </div>
                            <div className="rounded-lg border border-border/50 bg-background/40 p-3">
                              <p className="text-xs text-muted-foreground">Estado</p>
                              <p className={cn("text-sm font-semibold", sharedParticipantsDraftSummary.canSave ? "text-emerald-400" : "text-red-400")}>
                                {sharedParticipantsDraftSummary.canSave ? "Listo para guardar" : "Ajusta el reparto"}
                              </p>
                            </div>
                          </div>
                          <p className="mb-3 text-xs text-muted-foreground">
                            El reparto pertenece a una sola actividad de mantenimiento. Cada técnico conserva su entrega independiente; el administrador puede definir el porcentaje de cada uno antes de aprobar.
                          </p>
                          <div className="space-y-2">
                            {sharedParticipantsDraftSummary.participants.map((participant) => (
                              <div key={participant.reportId} className="grid grid-cols-1 gap-2 rounded-lg border border-border/50 bg-background/40 p-3 sm:grid-cols-[minmax(0,1fr)_110px_140px]">
                                <div>
                                  <p className="text-sm font-medium text-foreground">{participant.nombre}</p>
                                  <p className="text-xs text-muted-foreground">Reporte independiente del técnico</p>
                                </div>
                                <div className="relative">
                                  <Input
                                    data-testid={`approval-participant-percentage-${participant.reportId}`}
                                    type="number"
                                    min="0"
                                    max="100"
                                    step="0.01"
                                    value={String(participant.percentage)}
                                    onChange={(e) => handleSharedParticipantPercentageChange(participant.reportId, e.target.value)}
                                    className="h-9 bg-background/70 border-border/50 text-right text-foreground"
                                    aria-label={`Porcentaje de ${participant.nombre}`}
                                  />
                                </div>
                                <div className="relative h-9 self-start">
                                  <DollarSign className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gold" />
                                  <Input
                                    data-testid={`approval-participant-amount-${participant.reportId}`}
                                    type="number"
                                    min="0"
                                    value={String(participant.amount)}
                                    onChange={(e) => handleSharedParticipantAmountChange(participant.reportId, e.target.value)}
                                    className="h-9 pl-9 bg-background/70 border-border/50 text-right text-gold"
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                          <div className="mt-3 flex justify-end">
                            <Button
                              type="button"
                              variant="outline"
                              data-testid="approval-save-split"
                              className="gap-2 border-gold/30 text-gold hover:bg-gold/10 hover:text-gold"
                              onClick={handleSaveParticipantSplit}
                              disabled={!isSharedParticipantDraftDirty || !sharedParticipantsDraftSummary.canSave || savingParticipantSplit || savingCost || processing}
                            >
                              {savingParticipantSplit ? (
                                <div className="h-4 w-4 animate-spin rounded-full border-2 border-gold border-t-transparent" />
                              ) : (
                                <Save className="h-4 w-4" />
                              )}
                              {savingParticipantSplit ? "Guardando reparto..." : "Guardar reparto técnico"}
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}
                    {selectedReport.tipo === "visita_tecnica" && companySettings && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Default global actual para visitas técnicas: {formatCurrency(companySettings.costoVisitaTecnicaDefault)}.
                      </p>
                    )}
                  </div>
                  {selectedReport.fechaAprobacionLider && (
                    <div className="text-right">
                      <p className="text-xs text-muted-foreground">Aprobado por líder</p>
                      <p className="text-sm text-foreground">{selectedReport.fechaAprobacionLider}</p>
                    </div>
                  )}
                </div>

                {hasTechnicianChange && (
                  <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-foreground">{getValueChangeLabel(selectedReport)}</p>
                        <p className="text-xs text-muted-foreground">
                          Comparación entre el valor real registrado y la sugerencia recibida o el valor aplicado por administración.
                        </p>
                      </div>
                      <Badge variant="outline" className="text-xs bg-amber-500/10 text-amber-400 border-amber-500/20">
                        Ajuste {formatCurrencyDelta(costDelta)}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="rounded-lg border border-border/50 bg-secondary/20 p-3">
                        <p className="text-xs text-muted-foreground">{getDefaultValueLabel(selectedReport)}</p>
                        <p className="text-sm font-semibold text-foreground">{formatCurrency(comparisonReferenceValue)}</p>
                      </div>
                      <div className="rounded-lg border border-border/50 bg-secondary/20 p-3">
                        <p className="text-xs text-muted-foreground">{comparisonCurrentLabel}</p>
                        <p className="text-sm font-semibold text-gold">{formatCurrency(comparisonCurrentValue)}</p>
                      </div>
                      <div className="rounded-lg border border-border/50 bg-secondary/20 p-3">
                        <p className="text-xs text-muted-foreground">Diferencia</p>
                        <p className={cn("text-sm font-semibold", costDelta >= 0 ? "text-amber-400" : "text-emerald-400")}>
                          {formatCurrencyDelta(costDelta)}
                        </p>
                      </div>
                    </div>
                    <div className="rounded-lg border border-border/50 bg-secondary/20 p-3">
                      <p className="text-xs text-muted-foreground">{getReasonLabel(selectedReport)}</p>
                        <p className="text-sm text-foreground/80">
                          {modalSuggestionReason || selectedReport.motivoSugerenciaValor || selectedReport.motivoModificacionValor || "No se registró una justificación para este valor."}
                        </p>
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-3 border-t border-border/50 pt-2 sm:flex-row sm:items-center sm:justify-between">
                  <Button
                    variant="outline"
                    className="gap-2 border-red-500/30 text-red-400 hover:bg-red-500/10 hover:text-red-400"
                    onClick={() => handleDelete(selectedReport)}
                    disabled={processing || isDeleting}
                  >
                    {isDeleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                    {isDeleting ? "Eliminando..." : "Eliminar"}
                  </Button>
                  <div className="flex justify-end gap-2">
                    {normalizedModalStatus === "pendiente" ? (
                      <>
                        <Button
                          variant="outline"
                          className="gap-2 border-red-500/30 text-red-400 hover:bg-red-500/10 hover:text-red-400"
                          onClick={() => handleReject(selectedReport)}
                          disabled={processing || isDeleting}
                        >
                          <XCircle className="h-4 w-4" />
                          Rechazar
                        </Button>
                        <Button
                          className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                          data-testid="approval-approve"
                          onClick={() => handleApprove(selectedReport)}
                          disabled={processing || isDeleting}
                        >
                          {processing ? (
                            <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" />
                          )}
                          {processing ? "Procesando..." : isSharedPricing ? "Aprobar actividad" : "Aprobar"}
                        </Button>
                      </>
                    ) : (
                      <Button
                        variant="outline"
                        data-testid="approval-reactivate"
                        className="gap-2 border-cyan-neon/30 text-cyan-neon hover:bg-cyan-neon/10 hover:text-cyan-neon"
                        onClick={() => handleReactivate(selectedReport)}
                        disabled={processing || isDeleting}
                      >
                        <RotateCcw className="h-4 w-4" />
                        Reactivar
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
