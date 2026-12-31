// Ayuda (9.4.8): solo el manual de lo que la persona puede hacer. Cada sección aparece si sus permisos la incluyen;
// nunca se muestran manuales de otros roles ni la administración del sistema a quien no la tiene.
import { useApp } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import { BotonApk, GuiaIphone } from '../ui/apk.jsx';

const SECCIONES = [
  {
    ver: (p) => p('reportar'), t: 'Reportar un daño (menos de un minuto)',
    c: <>
      <ol>
        <li>Toque el botón coral <strong>Reportar</strong>, o escanee el QR de la puerta: el lugar ya queda puesto.</li>
        <li>Elija el motel y la habitación o el área. Arriba salen los últimos que usó.</li>
        <li>Tome la foto. Se reduce sola y se le quita la ubicación.</li>
        <li>Toque qué se dañó. Si el equipo está registrado, elíjalo ahí mismo.</li>
        <li>Toque una frase o dicte el detalle y pulse <strong>Enviar reporte</strong>. Recibe un número, por ejemplo ALD-0012.</li>
      </ol>
      <p>Si ese daño ya está reportado, se lo muestra antes de enviar. Si sale a mitad de camino, el borrador queda guardado.</p>
      <p>En Android también puede compartir una foto desde WhatsApp y elegir Logbook.</p>
    </>,
  },
  {
    ver: (p) => p('fueraServicio'), t: 'Habitación fuera de servicio',
    c: <p>Si la habitación no se puede vender, active <strong>Fuera de servicio</strong> al reportar. Queda bloqueada hasta que se verifique el arreglo y el reporte queda «Muy urgente», salvo que escriba por qué debe tener otra prioridad.</p>,
  },
  {
    ver: (p) => p('tablero'), t: 'Prioridades y semáforo',
    c: ({ catalogo }) => <>
      <ul>
        {catalogo.prioridades.map((p) => <li key={p.codigo}><strong>{p.nombre}</strong> ({meta(p.horasObjetivo)}){p.uso ? `: ${p.uso.charAt(0).toLowerCase()}${p.uso.slice(1)}` : ''}</li>)}
      </ul>
      <p>El punto de color dice cómo va el tiempo: <span className="semaforo a_tiempo">verde a tiempo</span>, <span className="semaforo por_vencer">amarillo por vencer</span> (más del 75 % usado) y <span className="semaforo vencido">rojo vencido</span>. Mientras un pendiente está <strong>En espera</strong> el reloj se pausa.</p>
    </>,
  },
  {
    ver: (p, t) => t('pendientes.trabajar'), t: 'Atender pendientes',
    c: <>
      <p>Todo lo suyo está en <strong>Mis tareas</strong>, separado por motel (cada uno con su color).</p>
      <ol>
        <li><strong>Tomar</strong>: si hay pendientes sin asignar, tómelos (quedan a su nombre).</li>
        <li><strong>Iniciar</strong>: cuando empiece el trabajo.</li>
        <li><strong>En espera</strong>: si falta un repuesto, un proveedor o una autorización. Si es un repuesto, dígalo ahí: pasa solo a la <strong>Lista de compras</strong> y, cuando llega, el trabajo vuelve a «Para hacer».</li>
        <li><strong>Terminar</strong>: foto del arreglo, una frase de qué hizo y si usó repuestos. Si marcó «Iniciar» hace menos de 5 minutos, le pregunta a qué hora empezó de verdad. Agregue materiales (del inventario si existen), mano de obra o contratista con su valor.</li>
      </ol>
      <p>Use los comentarios para registrar avances, con foto si hace falta. Si lo reabren, vuelve a sus tareas con el comentario de por qué.</p>
    </>,
  },
  {
    ver: (p, t) => t('pendientes.asignar') || t('pendientes.prioridad'), t: 'Asignar y priorizar',
    c: <ul>
      <li><strong>Tablero</strong>: use «Sin asignar» y «Vencidos». Abra un pendiente y toque <strong>Asignar</strong>. Si Alfil está conectado, los técnicos de turno salen primero.</li>
      <li><strong>Prioridad</strong>: cámbiela si el reporte no la refleja (el tiempo objetivo cambia con ella).</li>
      <li>Un <strong>Muy urgente</strong> que sigue sin responsable después de 1 hora, o cualquier pendiente vencido sin responsable, le llega como aviso cada día hasta que se asigne.</li>
    </ul>,
  },
  {
    ver: (p, t) => t('pendientes.verificar') || t('pendientes.reabrir'), t: 'Decir si un arreglo quedó bien',
    c: ({ catalogo }) => <>
      <ol>
        <li>Cuando mantenimiento termina, le llega un aviso para que diga si quedó bien.</li>
        <li>Abra el pendiente, mire la foto de <strong>Después</strong> junto a la de <strong>Antes</strong> y revise la habitación.</li>
        <li>Toque <strong>Quedó bien</strong> o <strong>Sigue dañado</strong> (con una foto): en ese caso vuelve al mismo técnico.</li>
      </ol>
      <p>Nadie revisa su propio trabajo: lo hace quien reportó, Recepción o el Administrador. Si nadie responde en {catalogo.ajustes.horasVerificacionAuto || 48} horas, se cierra solo y queda como «Cierre automático».</p>
    </>,
  },
  {
    ver: (p) => p('misTareas'), t: 'Rutinas de hoy',
    c: <p>En <strong>Mis tareas</strong> salen las rutinas del día (por ejemplo, la piscina). Toque <strong>Hacer</strong>, llene la lista corta (cloro, pH, nivel, limpieza y foto) y listo. Si encuentra un daño, toque <strong>Reportar daño</strong> dentro de la rutina. La que no se hace queda «No realizada» y no se acumula.</p>,
  },
  { ver: (p, t) => t('pendientes.anular'), t: 'Anular', c: <p>Para duplicados o errores, siempre con motivo. No se borra: queda en el historial.</p> },
  {
    ver: (p, u) => u.compartido, t: 'Cuenta compartida', cuenta: true,
    c: <p>Al entrar el sistema pregunta «¿Quién está usando la cuenta?». Ese nombre queda en todo lo que reporte, comente o verifique, así: «Laura (Recepción Aladdin)». Al cambiar de turno, toque <strong>Cambiar</strong> en el menú, debajo del nombre de la cuenta.</p>,
  },
  {
    ver: (p) => p('cronograma') || p('ejecutarTareas'), t: 'Cronograma',
    c: <>
      <p>Los mantenimientos fijos (aires, tanques, extintores, colchones…) aparecen en el tablero unos días antes. En <strong>Cronograma</strong> está el año completo por motel (en Lista, por orden de lo que se vence; la vista Anual está en el computador).</p>
    </>,
  },
  {
    ver: (p) => p('ejecutarTareas'), t: 'Ejecutar una tarea del cronograma',
    c: <p>Abra la tarea, vaya activo por activo (o escanee su QR) y marque actividades, mediciones y resultado. Puede hacerlo en varios días y sin señal. Cuando todos estén marcados, toque «Terminar»: lo «No realizado» pasa solo a una tarea de reprogramación.</p>,
  },
  {
    ver: (p) => p('crearPlanes') || p('editarPlanes'), t: 'Planes y rutinas',
    c: <ul>
      <li><strong>Planes</strong>: un mantenimiento por tipo de activo (aires cada trimestre, tanques cada seis meses) con su formato, responsable y días de aviso.</li>
      <li><strong>Rutinas</strong>: lo que se repite por habitación o área (piscinas, plantas, filtros), con su lista de verificación. No cuentan como daños.</li>
      <li><strong>Mover</strong> una fecha pide motivo y queda en auditoría.</li>
    </ul>,
  },
  {
    ver: (p) => p('activos'), t: 'Activos y su QR',
    c: <p>Cada aire, colchón, mueble, tanque o extintor tiene un código (ALD-AA-0012) y una etiqueta con QR. Al escanearla se abre su hoja de vida; desde ahí se reporta un daño ligado al activo y, según sus permisos, se registra un mantenimiento, un traslado o un documento. En <strong>Completar datos</strong> va equipo por equipo: la foto de la placa llena marca, modelo y serie, y usted revisa antes de guardar.</p>,
  },
  { ver: (p) => p('crearActivos') || p('bajaActivos'), t: 'Crear, trasladar y dar de baja activos', c: <p>En <strong>Activos</strong> cree uno a uno o importe desde Excel. Dar de baja pide motivo y una foto; el historial se conserva.</p> },
  { ver: (p) => p('formatosPdf'), t: 'Formatos para entes de control', c: <p>Desde una tarea terminada: <strong>Formatos PDF</strong> (consolidado con una firma, o uno por activo con fotos). Cada PDF trae un QR que cualquiera puede escanear para comprobar que es auténtico.</p> },
  { ver: (p) => p('plantillas'), t: 'Editar formatos', c: <p>En <strong>Formatos</strong> defina actividades, mediciones, fotos y certificado. Si cambia el contenido, suba la versión: lo ya ejecutado conserva la suya.</p> },
  { ver: (p) => p('informes'), t: 'Informes', c: <p>Abiertos, vencidos, cerrados, tiempos, cumplimiento, retrabajo, habitaciones bloqueadas y comparación entre moteles. Toque un número o una barra para ver sus pendientes. Se exportan a Excel y PDF si tiene ese permiso.</p> },
  { ver: (p) => p('costos'), t: 'Costos y venta perdida', c: <p>Costos de daños y del cronograma por mes, motel, habitación y activo. La venta perdida es horas fuera de servicio × la tarifa por hora.</p> },
  { ver: (p) => p('verProveedores') || p('proveedores'), t: 'Proveedores', c: <p>Directorio con especialidad, contacto y certificación. 30 días antes de que se venza una certificación llega un aviso.</p> },
  { ver: (p) => p('materiales'), t: 'Repuestos en un arreglo o en el cronograma', c: <p>Al terminar un pendiente o al marcar un activo en una tarea, toque <strong>Agregar repuesto</strong>, búsquelo (ve cuántos hay en su motel) y escriba la cantidad: se descuenta de la bodega, su costo se suma al trabajo y queda en la hoja de vida del activo. Si lo compró por fuera, use <strong>Material comprado aparte</strong> con su valor. Si un pendiente en espera necesita un repuesto que ya está en bodega, resérvelo desde el pendiente.</p> },
  { ver: (p) => p('verRepuestos') || p('repuestos') || p('movimientosRepuestos'), t: 'Inventario de repuestos', c: <p>Cada motel tiene su existencia. Registre las compras con <strong>Movimiento › Entrada</strong> (cantidad, costo y factura), corrija con un ajuste por conteo (con motivo) o traslade entre moteles. El <strong>Kardex</strong> muestra entradas, salidas, saldo y costo promedio. En <strong>Lista de compras</strong> está lo que espera un pendiente (toque <strong>Llegó</strong> cuando lo reciba) y lo que llegó al mínimo, en Excel o PDF, y en <strong>Consumo</strong> lo usado por mes, motel, activo y categoría.</p> },
  { ver: (p) => p('verHerramientas'), t: 'Herramientas', c: <p>Cada herramienta tiene su código (HER-0001) y su etiqueta QR. Al escanearla se abre la ficha para <strong>Entregar</strong> (a quién y para qué pendiente) o <strong>Recibir</strong> (en qué estado vuelve; si vuelve dañada queda en reparación y puede reportar el daño). En <strong>Prestadas</strong> ve cuántos días lleva cada una fuera; si pasa del plazo, llega un aviso. Los equipos de medición avisan antes de su próxima calibración.</p> },
  { ver: (p) => p('chequeo'), t: 'Lista de chequeo', c: <p>Revise una habitación ítem por ítem: cada ítem malo crea un pendiente solo. Si hay chequeo programado, las habitaciones atrasadas aparecen marcadas.</p> },
  { ver: (p) => p('qr'), t: 'Códigos QR de habitaciones', c: <p>En <strong>Códigos QR</strong> imprima los de las puertas y áreas: al escanearlos se abre el reporte con la ubicación ya elegida.</p> },
  {
    ver: (p) => p('sistema'), t: 'Administración del sistema',
    c: <ul>
      <li><strong>Usuarios</strong>: crear, enviar el <strong>enlace para entrar</strong> por WhatsApp o QR (la persona crea su contraseña), editar, bloquear temporalmente o desactivar; restablecer claves; dar o quitar permisos puntuales; ver y cerrar sesiones; exigir verificación en dos pasos y dar más sesiones.</li>
      <li><strong>Roles y permisos</strong>: roles en columnas y permisos en filas; los cambios aplican de inmediato. Bloquear un rol pide motivo. Topes de usuarios por rol y por motel.</li>
      <li><strong>Empresa, unidades, habitaciones, categorías, clases de activo, tiempos, tarifas, lista de chequeo e importación</strong>.</li>
      <li><strong>Auditoría</strong>: ingresos, dispositivos nuevos, sesiones cerradas, «No fui yo» y cambios de permisos.</li>
      <li>Su sesión se cierra tras 30 minutos sin uso y siempre pide el código de la app autenticadora. Si pierde el acceso, se recupera en el servidor con <code>sudo ./logbook.sh superadmin</code>.</li>
    </ul>,
  },
];

const SIEMPRE = [
  { t: 'Buscar', c: <p>La lupa de arriba busca en todo: «hol 29», «recepción», «tv 1b», un número de pendiente o una persona. En el computador, Ctrl + K.</p> },
  { t: 'Sin señal', c: <p>Si no hay internet, lo que reporte o marque queda guardado en el celular y se envía solo cuando vuelve la señal, aunque haya tenido que volver a entrar. Arriba dice cuántos faltan por enviar: ahí puede verlos o reintentar.</p> },
  { t: 'Entrar con PIN o huella', c: <p>En su celular, abra <strong>Mi cuenta</strong> y active la huella, el rostro o un PIN de 6 números. Sirve solo en ese celular.</p> },
  { t: 'Sesiones y seguridad', c: <p>Puede tener abierta una sesión en un computador y otra en un celular, sin que se cierren por tiempo. Si entra desde otro celular, el anterior se cierra. Cada ingreso desde un equipo nuevo le llega como aviso: si no fue usted, toque <strong>No fui yo</strong>. En <strong>Mi cuenta</strong> ve sus sesiones abiertas.</p> },
  { t: 'Avisos en el celular', c: <p>En <strong>Mi cuenta</strong> toque «Activar avisos». En Android funciona en Chrome y en la app. En iPhone los avisos solo llegan si agrega Logbook a la pantalla de inicio (Safari › Compartir › «Agregar a inicio»).</p> },
];

/** Tiempo objetivo como está en Configuración: «4 h», «15 días». */
const meta = (h) => (h > 72 && h % 24 === 0 ? `${h / 24} días` : `${String(h).replace('.', ',')} h`);

export default function Ayuda() {
  const { puede, tiene, usuario, nombreRol, catalogo } = useApp();
  const visibles = SECCIONES.filter((s) => (s.cuenta ? s.ver(puede, usuario) : s.ver(puede, tiene)));
  return (
    <>
      <Cabecera titulo="Ayuda" sub={`Lo que puede hacer como ${nombreRol}`} />
      <div className="contenido estrecho">
        <section className="panel panel-cuerpo manual">
          <h2>{nombreRol}</h2>
          {visibles.map((s) => <div key={s.t}><h3>{s.t}</h3>{typeof s.c === 'function' ? s.c({ catalogo }) : s.c}</div>)}
          {SIEMPRE.map((s) => <div key={s.t}><h3>{s.t}</h3>{s.c}</div>)}
          <h3>Logbook en el celular</h3>
          <p>En Android, descargue la app. En iPhone, agréguela a la pantalla de inicio desde Safari: queda igual que una app y recibe avisos.</p>
          <BotonApk siempre />
          <GuiaIphone siempre />
        </section>
        <p className="tenue peq" style={{ textAlign: 'center' }}>Logbook · Ocloudev</p>
      </div>
    </>
  );
}
