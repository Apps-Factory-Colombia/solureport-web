export type UserRole = "admin" | "tecnico" | "lider" | "supervisor";

export type UserStatus = "activo" | "inactivo";

export type ScheduleDay = "lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo";

export interface UserSchedule {
  id?: string;
  usuarioId?: string;
  diaSemana: ScheduleDay;
  activo: boolean;
  horaEntrada?: string;
  horaSalida?: string;
}

export type UserScheduleDraft = UserSchedule;

export interface User {
  id: string;
  nombre: string;
  apellido: string;
  cedula?: string;
  email: string;
  telefono: string;
  rol: UserRole;
  estado: UserStatus;
  grupoId?: string;
  esLider?: boolean;
  tieneRecorrido?: boolean;
  tieneMoto?: boolean;
  esSupervisor?: boolean;
  horaEntrada?: string;
  horaSalida?: string;
  horarios?: UserSchedule[];
  fechaCreacion: string;
  avatar?: string;
}

export interface WorkGroup {
  id: string;
  nombre: string;
  liderId: string;
  miembros: string[];
  reporterosIds?: string[];
  estado: "activo" | "inactivo";
  fechaCreacion: string;
}

export interface Client {
  id: string;
  nombre: string;
  nitCedula: string;
  edificio: string;
  direccion: string;
  contacto: string;
  correo: string;
  correoAliado?: string;
  telefono: string;
  frecuenciaMantenimiento: number;
  puertasPeatonales: number;
  puertasVehiculares: number;
  estado: "activo" | "inactivo";
  fechaCreacion: string;
}

export type MaintenanceStatus = "programado" | "en_ejecucion" | "realizado" | "pendiente";

export interface MaintenanceParticipant {
  id?: string;
  usuarioId: string;
  porcentaje: number;
  valorCalculado: number;
  rol?: "principal" | "acompanante";
  estado?: "activo" | "retirado";
  estadoReporte?: "pendiente" | "enviada" | "aprobada" | "rechazada";
  entregaId?: string;
}

export interface Maintenance {
  id: string;
  codigoRegistro?: string;
  clienteId: string;
  tecnicoId: string;
  origen?: "mantenimiento" | "contrato";
  contratoId?: string;
  contratoMantenimientoId?: string;
  fechaProgramada: string;
  horaProgramada?: string;
  proximaFecha?: string;
  estado: MaintenanceStatus;
  observaciones?: string;
  tipoPendiente?: string;
  descripcionPendiente?: string;
  valorRecaudado?: number;
  costoTecnicoTotal?: number;
  participantes?: MaintenanceParticipant[];
  fechaCreacion: string;
  fechaCierre?: string;
  adminCompletadoAt?: string;
}

export interface MaintenanceReport {
  id: string;
  codigoRegistro?: string;
  mantenimientoId: string;
  tecnicoId: string;
  clienteId: string;
  fotosAntes: string[];
  fotosDespues: string[];
  observaciones: string;
  fechaGeneracion: string;
  enviado: boolean;
  fechaEnvio?: string;
  firmaReceptor?: string;
  firmado?: boolean;
  datosReceptor?: { nombre: string; cedula: string; cargo: string };
  fotoBitacora?: string;
  tipoPendiente?: string;
  descripcionPendiente?: string;
}

export interface Activity {
  id: string;
  codigo: string;
  descripcion: string;
  valorEconomico: number;
  estado: "activo" | "inactivo";
  historialPrecios: PriceHistory[];
  fechaCreacion: string;
}

export interface PriceHistory {
  fecha: string;
  valorAnterior: number;
  valorNuevo: number;
}

export interface LiquidationEntry {
  id: string;
  codigoRegistro?: string;
  actividadId: string;
  grupoId: string;
  lugar: string;
  fecha: string;
  fotoEvidencia?: string;
  participantes: LiquidationParticipant[];
  periodoId: string;
}

export interface LiquidationParticipant {
  tecnicoId: string;
  porcentaje: number;
  valorCalculado: number;
}

export interface LiquidationPeriod {
  id: string;
  fechaInicio: string;
  fechaFin: string;
  estado: "abierto" | "cerrado";
  fechaCierre?: string;
  liquidacionCongeladaEn?: string;
  arrastrePendientesEn?: string;
  liquidacionVersion?: number;
}

export interface CompanySettings {
  nombre: string;
  logo: string;
  correoRemitente: string;
  correoEmpresa: string;
  plantillaReportePDF: string;
  porcentajeDescuentoTardanza: number;
  horaInicioDescuentoTardanza?: string;
  diasDescuentoAutomatico?: ScheduleDay[];
  horaDescuentoAutomatico?: string;
  porcentajeDescuentoNoReportado?: number;
  minutosGraciaTardanza?: number;
  minutosCorteNoReportado?: number;
  minutosNoReportado?: number;
  porcentajeDescuentoReposicion?: number;
  memorandoAsistenciaAutomatico?: boolean;
  fundamentoAsistencia?: string;
  regimenSancionatorioAsistencia?: string;
  porcentajeExtraLider: number;
  extraLiderActivo: boolean;
  costoRevisionLider: number;
  costoVisitaTecnicaDefault: number;
  costoRecorridoNormal: number;
  costoRecorridoHerramienta: number;
}

export interface MaintenanceContract {
  id: string;
  clienteId: string;
  anio: number;
  mesInicio: number;
  diaInicio: number;
  puertasPeatonales: number;
  puertasVehiculares: number;
  valorPuertaPeatonal: number;
  valorPuertaVehicular: number;
  costoTotalAnual: number;
  cantidadMantenimientos: number;
  costoPorMantenimiento: number;
  /** Asignación predeterminada para las filas futuras del cronograma. */
  grupoId?: string;
  tecnicoId?: string;
  mantenimientosRealizados: MantenimientoContrato[];
  estado: "activo" | "cerrado";
  fechaCreacion: string;
}

export interface MantenimientoContrato {
  id: string;
  /** Orden del mantenimiento dentro del contrato (1..cantidadMantenimientos). */
  numero?: number;
  /** Mes calendario derivado de fechaProgramada (1..12). */
  mes: number;
  fechaProgramada: string;
  fechaRealizado?: string;
  tecnicoId?: string;
  estado: "pendiente" | "programado" | "realizado";
  valorRecaudado: number;
}

export interface TechnicalVisit {
  id: string;
  codigoRegistro?: string;
  clienteId: string;
  tecnicoId: string;
  liderId?: string;
  fecha: string;
  descripcion: string;
  tipoVisita: string;
  observaciones?: string;
  ubicacion?: string;
  edificio?: string;
  nombreReceptor?: string;
  firmaReceptorUrl?: string;
  tieneBitacora?: boolean;
  fotoBitacoraUrl?: string;
  costoVisitaTecnicaDefault?: number;
  costoCliente?: number;
  valorModificado?: boolean;
  motivoModificacionValor?: string;
  valorCobradoCliente: number;
  estado: string;
  fotosAntes?: string[];
  fotosDespues?: string[];
  fechaCreacion: string;
}

export interface ArrivalRecord {
  id: string;
  usuarioId: string;
  fecha: string;
  horaEsperada: string;
  horaLlegada: string;
  horaSalidaProgramada?: string;
  horaSalidaReal?: string;
  estadoEntrada?: "a_tiempo" | "tarde" | "no_reportado";
  estadoSalida?: "normal" | "salida_anticipada" | "no_reportado";
  tarde: boolean;
  minutosRetraso: number;
  minutosAdeudados?: number;
  categoriaLlegada?: "a_tiempo" | "tardanza_leve" | "reposicion" | "tardanza_mayor" | "no_reportado";
  reglaId?: string;
  reglaVersion?: string;
  porcentajeReglaAplicada?: number;
  tipoDescuento?: string;
  calculadoEn?: string;
  motivoAjuste?: string;
  ajustadoPorId?: string;
  ajustadoEn?: string;
  razonTardanza?: string;
  fotoLlegadaUrl?: string;
  ubicacionLlegadaPrecisionMetros?: number;
  ubicacionLlegadaTimestamp?: string;
  ubicacionLlegadaDireccion?: string;
  mensajeEnviado?: string;
  tipoMensaje?: "pedagogico" | "citacion_descargos";
  descuentoAplicado: boolean;
  porcentajeDescuento: number;
  fechaCreacion: string;
}

export type AttendanceMemoStatus = "pendiente" | "generado" | "por_firmar" | "firmado" | "anulado";

export interface AttendanceMemoEvent {
  id?: string;
  asistenciaId?: string;
  fecha: string;
  horaProgramada?: string;
  horaLlegada?: string;
  minutosRetraso: number;
  minutosAdeudados: number;
  estado?: string;
  categoria?: string;
  porcentaje: number;
  fotoUrl?: string;
  ubicacion?: string;
}

export interface AttendanceMemo {
  id: string;
  usuarioId?: string;
  usuarioNombre?: string;
  periodoId?: string;
  periodoFechaInicio?: string;
  periodoFechaFin?: string;
  numero: string;
  tipo: string;
  estado: AttendanceMemoStatus;
  titulo: string;
  narrativa?: string;
  fundamento?: string;
  regimenSancionatorio?: string;
  plantillaVersion?: string;
  pdfUrl?: string;
  generadoEn: string;
  firmadoEn?: string;
  anuladoEn?: string;
  motivoAnulacion?: string;
  eliminadoEn?: string;
  firmaTrabajadorNombre?: string;
  firmaTrabajadorDocumento?: string;
  eventos: AttendanceMemoEvent[];
}

export interface AttendanceDaySummary {
  fecha: string;
  total: number;
  reportados: number;
  aTiempo: number;
  tardanzas: number;
  reposiciones: number;
  noReportados: number;
  minutosAdeudados: number;
  descuentoTotal: number;
}

export interface AttendanceFortnightlyReport {
  fechaInicio: string;
  fechaFin: string;
  periodoId?: string;
  generatedAt: string;
  summary: {
    eventos: number;
    trabajadores: number;
    minutosAdeudados: number;
    tardanzasLeves: number;
    tardanzasMayores: number;
    noReportados: number;
    descuentoTotal: number;
  };
  trabajadores: Array<{
    usuarioId: string;
    nombre: string;
    eventos: number;
    minutosAdeudados: number;
    tardanzasLeves: number;
    tardanzasMayores: number;
    noReportados: number;
    porcentajeDescuento: number;
    registros: ArrivalRecord[];
  }>;
}

export interface AttendanceHistorySummary {
  total: number;
  reportados: number;
  aTiempo: number;
  tardanzas: number;
  reposiciones: number;
  noReportados: number;
  minutosAdeudados: number;
}

export type TipoInforme = "mantenimiento_preventivo" | "visita_tecnica" | "recorrido" | "actividad_grupal";
export type EstadoAprobacion = "pendiente" | "aprobado" | "rechazado";
export type TipoRecorrido = "normal" | "con_herramienta";

export interface ActivityReport {
  id: string;
  actividadOperativaId?: string;
  participanteId?: string;
  codigoRegistro?: string;
  tipo: TipoInforme;
  mantenimientoId?: string;
  mantenimientoParticipanteId?: string;
  visitaTecnicaId?: string;
  recorridoId?: string;
  tipoVisita?: "imprevisto" | "garantia" | "emergencia" | "entregas";
  registroActividadId?: string;
  tecnicoId: string;
  liderGrupoId: string;
  grupoId: string;
  porcentajeParticipacion?: number;
  fecha: string;
  clienteId?: string;
  clienteNombre?: string;
  sedeNombre?: string;
  descripcion: string;
  actividadesRealizadas?: string;
  especificacion?: string;
  observaciones?: string;
  fotoEvidencia?: string;
  fotosAntes?: string[];
  fotosDespues?: string[];
  firmaReceptor?: string;
  firmado?: boolean;
  datosReceptor?: { nombre: string; cedula: string; cargo: string };
  bitacora?: boolean;
  fotoBitacora?: string;
  puntoPartida?: string;
  puntoLlegada?: string;
  tipoRecorrido?: TipoRecorrido;
  fotoHerramienta?: string;
  estadoAprobacionLider: EstadoAprobacion;
  estadoEntrega?: string;
  fechaAprobacionLider?: string;
  costoCliente?: number;
  costoActividadDefault?: number;
  valorSugerido?: number;
  valorSugeridoGlobal?: number;
  motivoSugerenciaValor?: string;
  valorModificado?: boolean;
  motivoModificacionValor?: string;
  costoActividad: number;
  costoAdministrable: boolean;
  correoEnviado: boolean;
  fechaUltimoEnvioCorreo?: string;
  periodoId: string;
  fechaCreacion: string;
  esHistoricoContrato?: boolean;
  valorActividadBaseGlobal?: number;
  valorActividadAplicadoGlobal?: number;
  liquidacionId?: string;
  liquidacionEstado?: "pendiente" | "aprobado" | "pagado" | "anulado";
  liquidacionCongelada?: boolean;
  liquidacionValorBase?: number;
  liquidacionValorGanado?: number;
  liquidacionValorGanadoOriginal?: number;
  liquidacionDescuentoTardanza?: number;
  liquidacionPorcentajeDescuentoTardanza?: number;
}

export interface LeaderApprovalBatch {
  id: string;
  liderId: string;
  grupoId: string;
  periodoId: string;
  reportesAprobados: string[];
  fechaCierre: string;
  costoLiderPorRevision: number;
  totalRevisiones: number;
  totalCostoLider: number;
}

export interface LeaderAccumulation {
  liderId: string;
  periodoId: string;
  totalAprobadoPago: number;
  totalPendientePago: number;
  extraLider: number;
  totalRecorridos: number;
  totalAcumulado: number;
  baseExtraLiderAprobado?: number;
  baseExtraLiderPendiente?: number;
  porcentajeExtraLiderAplicado: number;
  extraLiderActivo: boolean;
  tecnicosExcluidosExtraIds?: string[];
}
