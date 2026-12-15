import { Seeder, SeederFactoryManager } from 'typeorm-extension';
import { DataSource, DeepPartial } from 'typeorm';
import { assertSeedPermitido } from '../seed-guard';
import * as bcrypt from 'bcrypt';
import { BCRYPT_ROUNDS } from '../../modules/seguridad/password.constants';
import { Usuario } from '../../modules/seguridad/entities/usuario.entity';
import { Rol } from '../../modules/seguridad/entities/rol.entity';
import { ROLES_MPP_CATALOG } from '../../modules/seguridad/roles.constants';
import { Unidad } from '../../modules/estructura-organizacional/entities/unidad.entity';
import { Cargo } from '../../modules/estructura-organizacional/entities/cargo.entity';
import { Proceso } from '../../modules/procesos/entities/proceso.entity';
import { Procedimiento } from '../../modules/procesos/entities/procedimiento.entity';
import { Actividad } from '../../modules/flujo/entities/actividad.entity';
import { Operacion } from '../../modules/flujo/entities/operacion.entity';
import { DocumentoSalida } from '../../modules/flujo/entities/documento-salida.entity';
import { Accion } from '../../modules/flujo/entities/accion.entity';
import { Figura } from '../../modules/flujo/entities/figura.entity';
import { Tarea } from '../../modules/flujo/entities/tarea.entity';
import { Requisitos } from '../../modules/recursos/entities/requisitos.entity';
import { Riesgo } from '../../modules/recursos/entities/riesgo.entity';
import { Control } from '../../modules/recursos/entities/control.entity';
import { Equipo } from '../../modules/recursos/entities/equipo.entity';
import { SistemaInformacion } from '../../modules/recursos/entities/sistema-informacion.entity';
import { Normativa } from '../../modules/calidad/entities/normativa.entity';
import { Indicador } from '../../modules/calidad/entities/indicador.entity';

export default class InitialSeeder implements Seeder {
  public async run(
    dataSource: DataSource,
    _factoryManager: SeederFactoryManager,
  ): Promise<any> {
    assertSeedPermitido('seed-1 vacía TODAS las tablas (TRUNCATE)');
    // Limpiar tablas (Trunca con CASCADE para manejar las FK)
    const entities = dataSource.entityMetadatas;
    const tableNames = entities
      .map((entity) => `"${entity.tableName}"`)
      .join(', ');
    await dataSource.query(`TRUNCATE ${tableNames} RESTART IDENTITY CASCADE;`);

    const passwordHash = await bcrypt.hash('password123', BCRYPT_ROUNDS);

    // ==========================================
    // 1. ROLES Y USUARIOS (catálogo operativo MPP)
    // ==========================================
    const rolRepo = dataSource.getRepository(Rol);
    const roles = await rolRepo.save(
      ROLES_MPP_CATALOG.map((r) => ({ ...r })) as DeepPartial<Rol>[],
    );

    const userRepo = dataSource.getRepository(Usuario);
    const usuarios = [];
    for (let i = 1; i <= 10; i++) {
      const user = await userRepo.save({
        username: `user${i}`,
        password: passwordHash,
        correo: `user${i}@mpp.com`,
        activo: true,
        roles: [roles[(i - 1) % roles.length]],
      });
      usuarios.push(user);
    }

    // ==========================================
    // 2. ESTRUCTURA ORGANIZACIONAL
    // ==========================================
    const cargoRepo = dataSource.getRepository(Cargo);
    const cargos = await cargoRepo.save([
      {
        id_cargo: 1,
        nombre: 'Director General',
        descripcion: 'Máxima autoridad',
      },
      {
        id_cargo: 2,
        nombre: 'Jefe de Desarrollo',
        descripcion: 'Lidera equipo técnico',
      },
      { id_cargo: 3, nombre: 'Analista QA', descripcion: 'Asegura la calidad' },
      {
        id_cargo: 4,
        nombre: 'Especialista en Procesos',
        descripcion: 'Documenta flujos',
      },
      {
        id_cargo: 5,
        nombre: 'Asistente Administrativo',
        descripcion: 'Apoyo operativo',
      },
      {
        id_cargo: 6,
        nombre: 'Consultor Externo',
        descripcion: 'Asesoría técnica',
      },
      {
        id_cargo: 7,
        nombre: 'Técnico de Soporte',
        descripcion: 'Hardware y redes',
      },
      {
        id_cargo: 8,
        nombre: 'Auditor Interno',
        descripcion: 'Revisión de normas',
      },
      {
        id_cargo: 9,
        nombre: 'Secretario Ejecutivo',
        descripcion: 'Gestión de agenda',
      },
      {
        id_cargo: 10,
        nombre: 'Líder de Proyecto',
        descripcion: 'Gestión de tiempos y recursos',
      },
    ] as DeepPartial<Cargo>[]);

    const isProd = process.env.NODE_ENV === 'production';

    const unidadRepo = dataSource.getRepository(Unidad);
    if (!isProd) {
      await unidadRepo.save([
        {
          id_unidad: 1,
          nombre: 'Dirección de Tecnología',
          sigla: 'DT',
          nivel: '1',
          tipo_unidad: 'Sustantiva',
          cargos: [cargos[1], cargos[2]],
        },
        {
          id_unidad: 2,
          nombre: 'Gerencia de Finanzas',
          sigla: 'GF',
          nivel: '1',
          tipo_unidad: 'Apoyo',
          cargos: [cargos[4]],
        },
        {
          id_unidad: 3,
          nombre: 'Departamento de Calidad',
          sigla: 'DC',
          nivel: '2',
          tipo_unidad: 'Asesoría',
          cargos: [cargos[7]],
        },
        {
          id_unidad: 4,
          nombre: 'Unidad de Procesos',
          sigla: 'UP',
          nivel: '2',
          tipo_unidad: 'Sustantiva',
          cargos: [cargos[3]],
        },
        {
          id_unidad: 5,
          nombre: 'Recursos Humanos',
          sigla: 'RRHH',
          nivel: '1',
          tipo_unidad: 'Apoyo',
          cargos: [cargos[8]],
        },
        {
          id_unidad: 6,
          nombre: 'Auditoría Interna',
          sigla: 'AI',
          nivel: '1',
          tipo_unidad: 'Control',
          cargos: [cargos[7]],
        },
        {
          id_unidad: 7,
          nombre: 'Mantenimiento',
          sigla: 'MANT',
          nivel: '2',
          tipo_unidad: 'Apoyo',
          cargos: [cargos[6]],
        },
        {
          id_unidad: 8,
          nombre: 'Ventas',
          sigla: 'VNT',
          nivel: '1',
          tipo_unidad: 'Sustantiva',
          cargos: [cargos[9]],
        },
        {
          id_unidad: 9,
          nombre: 'Logística',
          sigla: 'LOG',
          nivel: '2',
          tipo_unidad: 'Sustantiva',
          cargos: [cargos[5]],
        },
        {
          id_unidad: 10,
          nombre: 'Comunicación',
          sigla: 'COM',
          nivel: '2',
          tipo_unidad: 'Asesoría',
          cargos: [cargos[0]],
        },
      ] as DeepPartial<Unidad>[]);
    } else {
      console.log(
        'Entorno de producción: se omite el seeding de unidades locales. El servicio MOF se encargará de la sincronización oficial.',
      );
    }

    // ==========================================
    // 3. PROCESOS Y PROCEDIMIENTOS
    // ==========================================
    const procesoRepo = dataSource.getRepository(Proceso);
    const procesos = await procesoRepo.save([
      {
        nombre: 'Gestión de Desarrollo',
        descripcion: 'Ciclo de vida del software',
        tipo_proceso: 'Sustantivo',
      },
      {
        nombre: 'Contratación de Personal',
        descripcion: 'Ingreso de nuevos talentos',
        tipo_proceso: 'Apoyo',
      },
      {
        nombre: 'Auditoría Anual',
        descripcion: 'Revisión general de cumplimiento',
        tipo_proceso: 'Estratégico',
      },
      {
        nombre: 'Soporte Técnico',
        descripcion: 'Atención a incidentes',
        tipo_proceso: 'Apoyo',
      },
      {
        nombre: 'Planificación Estratégica',
        descripcion: 'Metas a largo plazo',
        tipo_proceso: 'Estratégico',
      },
      {
        nombre: 'Compras Menores',
        descripcion: 'Adquisición de insumos',
        tipo_proceso: 'Apoyo',
      },
      {
        nombre: 'Gestión de Calidad',
        descripcion: 'Monitoreo de estándares',
        tipo_proceso: 'Sustantivo',
      },
      {
        nombre: 'Atención al Cliente',
        descripcion: 'Resolución de dudas',
        tipo_proceso: 'Sustantivo',
      },
      {
        nombre: 'Mantenimiento de Redes',
        descripcion: 'Infraestructura IT',
        tipo_proceso: 'Apoyo',
      },
      {
        nombre: 'Desarrollo de Mercado',
        descripcion: 'Expansión comercial',
        tipo_proceso: 'Estratégico',
      },
    ] as DeepPartial<Proceso>[]);

    const procedimientoRepo = dataSource.getRepository(Procedimiento);
    const procedimientos = await procedimientoRepo.save([
      {
        nombre: 'Despliegue en Producción',
        codigo: 'PROC-IT-001',
        objetivos: 'Llevar código a prod',
        alcance: 'Toda el área IT',
        proceso: procesos[0],
      },
      {
        nombre: 'Entrevista Técnica',
        codigo: 'PROC-RH-002',
        objetivos: 'Evaluar candidatos',
        alcance: 'RRHH e IT',
        proceso: procesos[1],
      },
      {
        nombre: 'Checklist de Auditoría',
        codigo: 'PROC-AI-003',
        objetivos: 'Verificar normas',
        alcance: 'Toda la empresa',
        proceso: procesos[2],
      },
      {
        nombre: 'Reemplazo de Hardware',
        codigo: 'PROC-ST-004',
        objetivos: 'Cambiar equipos fallidos',
        alcance: 'Soporte',
        proceso: procesos[3],
      },
      {
        nombre: 'Definición de KPIs',
        codigo: 'PROC-PE-005',
        objetivos: 'Establecer métricas',
        alcance: 'Gerencia',
        proceso: procesos[4],
      },
      {
        nombre: 'Solicitud de Cotización',
        codigo: 'PROC-CO-006',
        objetivos: 'Obtener precios',
        alcance: 'Compras',
        proceso: procesos[5],
      },
      {
        nombre: 'Control de Documentos',
        codigo: 'PROC-GC-007',
        objetivos: 'Organizar archivos',
        alcance: 'Calidad',
        proceso: procesos[6],
      },
      {
        nombre: 'Registro de Ticket',
        codigo: 'PROC-AC-008',
        objetivos: 'Atender reclamos',
        alcance: 'Atención Cliente',
        proceso: procesos[7],
      },
      {
        nombre: 'Backup de Base de Datos',
        codigo: 'PROC-RED-009',
        objetivos: 'Resguardar info',
        alcance: 'Infraestructura',
        proceso: procesos[8],
      },
      {
        nombre: 'Análisis de Competencia',
        codigo: 'PROC-DM-010',
        objetivos: 'Estudiar mercado',
        alcance: 'Comercial',
        proceso: procesos[9],
      },
    ] as DeepPartial<Procedimiento>[]);

    // ==========================================
    // 4. FLUJO (OPERACIONES, ACTIVIDADES, ACCIONES, TAREAS)
    // ==========================================
    const operacionRepo = dataSource.getRepository(Operacion);
    const operaciones = await operacionRepo.save([
      {
        orden: 1,
        procedimiento: procedimientos[0],
      },
      {
        orden: 1,
        procedimiento: procedimientos[1],
      },
      {
        orden: 1,
        procedimiento: procedimientos[2],
      },
      {
        orden: 1,
        procedimiento: procedimientos[3],
      },
      {
        orden: 1,
        procedimiento: procedimientos[4],
      },
      {
        orden: 1,
        procedimiento: procedimientos[5],
      },
      {
        orden: 1,
        procedimiento: procedimientos[6],
      },
      {
        orden: 1,
        procedimiento: procedimientos[7],
      },
      {
        orden: 1,
        procedimiento: procedimientos[8],
      },
      {
        orden: 1,
        procedimiento: procedimientos[9],
      },
    ] as DeepPartial<Operacion>[]);
    const salidasDemo = [
      'Revisión de Código',
      'Preparación de Sala',
      'Revisión de Documentos',
      'Diagnóstico Inicial',
      'Taller de Lluvia de Ideas',
      'Búsqueda de Proveedores',
      'Clasificación de Normas',
      'Recepción de Llamada',
      'Cierre de Sesiones',
      'Recolección de Datos',
    ];
    await dataSource.getRepository(DocumentoSalida).save(
      operaciones.map((op, i) => ({
        id_operacion: op.id_operaciones,
        descripcion: salidasDemo[i],
        orden: 0,
      })),
    );

    const actividadRepo = dataSource.getRepository(Actividad);
    const actividades = await actividadRepo.save(
      operaciones.map((op, i) => ({
        descripcion: `Actividad ${i + 1}`,
        orden: 1,
        operacion: op,
      })) as DeepPartial<Actividad>[],
    );

    const figuraRepo = dataSource.getRepository(Figura);
    const figuras = await figuraRepo.save([
      { nombre: 'Círculo', codigo: 'circulo', es_oficial: true },
      { nombre: 'Rectángulo', codigo: 'rectangulo', es_oficial: true },
      { nombre: 'Rombo', codigo: 'rombo', es_oficial: true },
      { nombre: 'Elipse', codigo: 'elipse', es_oficial: true },
      { nombre: 'Paralelogramo', codigo: 'paralelogramo', es_oficial: true },
      { nombre: 'Triángulo', codigo: 'triangulo', es_oficial: true },
      { nombre: 'Hexágono', codigo: 'hexagono', es_oficial: true },
    ] as DeepPartial<Figura>[]);

    const figuraRectangulo = figuras.find((f) => f.codigo === 'rectangulo');
    const figuraCirculo = figuras.find((f) => f.codigo === 'circulo');
    const figuraRombo = figuras.find((f) => f.codigo === 'rombo');

    const accionRepo = dataSource.getRepository(Accion);
    const acciones = await accionRepo.save([
      { nombre_accion: 'Verificar', figura: figuraRectangulo },
      { nombre_accion: 'Registrar', figura: figuraRectangulo },
      { nombre_accion: 'Aprobar', figura: figuraRectangulo },
      { nombre_accion: 'Revisar', figura: figuraRombo },
      { nombre_accion: 'Enviar', figura: figuraRectangulo },
      { nombre_accion: 'Recibir', figura: figuraRectangulo },
      { nombre_accion: 'Analizar', figura: figuraRombo },
      { nombre_accion: 'Ejecutar', figura: figuraRectangulo },
      { nombre_accion: 'Notificar', figura: figuraRectangulo },
      { nombre_accion: 'Archivar', figura: figuraCirculo },
    ] as DeepPartial<Accion>[]);

    const tareaRepo = dataSource.getRepository(Tarea);
    await tareaRepo.save(
      actividades.map((act, i) => ({
        descripcion: `Descripción de tarea ${i + 1}`,
        texto_figura: `Tarea ${i + 1}`,
        orden: 1,
        actividad: act,
        accion: acciones[i % 10],
      })) as DeepPartial<Tarea>[],
    );

    // ==========================================
    // 5. REQUISITOS, RIESGOS, CONTROLES
    // ==========================================
    const reqRepo = dataSource.getRepository(Requisitos);
    await reqRepo.save(
      operaciones.map((op, i) => ({
        nombre: `Requisito ${i + 1}`,
        descripcion: 'Obligatorio',
        operacion: op,
      })) as DeepPartial<Requisitos>[],
    );

    const riesgoRepo = dataSource.getRepository(Riesgo);
    await riesgoRepo.save(
      operaciones.map((op, i) => ({
        nombre: `Riesgo ${i + 1}`,
        impacto: 'Alto',
        probabilidad: 'Media',
        operacion: op,
      })) as DeepPartial<Riesgo>[],
    );

    const controlRepo = dataSource.getRepository(Control);
    await controlRepo.save(
      operaciones.map((op, i) => ({
        nombre: `Control ${i + 1}`,
        descripcion: 'Mitigación automática',
        operacion: op,
      })) as DeepPartial<Control>[],
    );

    // ==========================================
    // 6. RECURSOS
    // ==========================================
    const equipoRepo = dataSource.getRepository(Equipo);
    const equipos = await equipoRepo.save([
      {
        nombre: 'Laptop Dell XPS',
        descripcion: 'Para desarrollo',
      },
      {
        nombre: 'Servidor ProLiant',
        descripcion: 'Host de BD',
      },
      { nombre: 'Switch Cisco', codigo: 'EQ-003', descripcion: 'Red Core' },
      {
        nombre: 'Monitor 27"',
        descripcion: 'Doble pantalla',
      },
      { nombre: 'Impresora Laser', codigo: 'EQ-005', descripcion: 'RRHH' },
      {
        nombre: 'Router Ubiquiti',
        descripcion: 'WiFi Oficina',
      },
      { nombre: 'Tablet iPad', codigo: 'EQ-007', descripcion: 'Diseño' },
      { nombre: 'UPS 3KVA', codigo: 'EQ-008', descripcion: 'Respaldo energía' },
      { nombre: 'Scanner 3D', codigo: 'EQ-009', descripcion: 'Prototipado' },
      { nombre: 'Cámara 4K', codigo: 'EQ-010', descripcion: 'Videollamadas' },
    ] as DeepPartial<Equipo>[]);

    const siRepo = dataSource.getRepository(SistemaInformacion);
    const sis = await siRepo.save([
      { nombre: 'Jira', version: '8.0' },
      { nombre: 'GitHub', version: 'Cloud' },
      { nombre: 'Slack', version: '4.2' },
      { nombre: 'Confluence', version: '7.1' },
      { nombre: 'Figma', version: 'Desktop' },
      { nombre: 'Zoom', version: '5.0' },
      { nombre: 'PostgreSQL', version: '15' },
      { nombre: 'Redis', version: '7' },
      { nombre: 'Docker', version: '24' },
      { nombre: 'VS Code', version: '1.80' },
    ] as DeepPartial<SistemaInformacion>[]);

    // Relaciones adicionales M:N desde el lado que tiene el JoinTable
    equipos[0].procedimientos = [procedimientos[0]];
    await equipoRepo.save(equipos[0]);

    sis[0].procedimientos = [procedimientos[0]];
    await siRepo.save(sis[0]);

    // ==========================================
    // 7. CALIDAD
    // ==========================================
    const normativaRepo = dataSource.getRepository(Normativa);
    await normativaRepo.save([
      { nombre: 'ISO 9001', descripcion: 'Gestión de Calidad' },
      { nombre: 'ISO 27001', descripcion: 'Seguridad de Info' },
      { nombre: 'GDPR', descripcion: 'Privacidad de Datos' },
      { nombre: 'ISO 14001', descripcion: 'Gestión Ambiental' },
      { nombre: 'ISO 45001', descripcion: 'Salud y Seguridad' },
      { nombre: 'SOC2', descripcion: 'Cumplimiento Cloud' },
      { nombre: 'PCI DSS', descripcion: 'Pagos con Tarjeta' },
      { nombre: 'HIPAA', descripcion: 'Salud USA' },
      { nombre: 'COBIT', descripcion: 'Gobierno IT' },
      { nombre: 'ITIL v4', descripcion: 'Servicios IT' },
    ] as DeepPartial<Normativa>[]);

    const indicadorRepo = dataSource.getRepository(Indicador);
    await indicadorRepo.save([
      { denominacion: 'Tiempo de Respuesta', formula: 'T2 - T1', meta: '2h' },
      {
        denominacion: 'Disponibilidad',
        formula: 'Uptime / Total',
        meta: '99.9%',
      },
      { denominacion: 'Satisfacción', formula: 'Promedio CSAT', meta: '4.5' },
      { denominacion: 'Bugs en Prod', formula: 'Count(Bugs)', meta: '< 5' },
      {
        denominacion: 'Tiempo de Contratación',
        formula: 'Dias Totales',
        meta: '15d',
      },
      {
        denominacion: 'Costo por Ticket',
        formula: 'Presupuesto / Tickets',
        meta: '$10',
      },
      {
        denominacion: 'Tasa de Rebote',
        formula: 'Visitas sin acción',
        meta: '< 20%',
      },
      {
        denominacion: 'Retention Rate',
        formula: 'Clientes activos',
        meta: '> 90%',
      },
      { denominacion: 'Velocidad de Carga', formula: 'MS carga', meta: '< 2s' },
      {
        denominacion: 'Cobertura de Tests',
        formula: 'Lineas cubiertas',
        meta: '> 80%',
      },
    ] as DeepPartial<Indicador>[]);

    console.log('Seed-1 completado con éxito! 🚀');
  }
}
