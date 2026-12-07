// Manual corto por rol. El del rol de la persona va abierto arriba.
import { useApp } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import { NOMBRE_ROL, ROLES } from '@logica/constantes.js';

const COMUN = (
  <>
    <h3>Reportar un daño (menos de un minuto)</h3>
    <ol>
      <li>Toque el botón rojo <strong>Reportar daño</strong>.</li>
      <li>Elija la habitación o el área (o escanee el código QR pegado en la puerta).</li>
      <li>Tome la foto. Se reduce sola y se le quita la ubicación.</li>
      <li>Toque la categoría, escriba un título corto (o toque una sugerencia) y elija la prioridad.</li>
      <li>Si la habitación no se puede vender, active <strong>Fuera de servicio</strong>. Queda bloqueada hasta que se verifique el arreglo.</li>
      <li>Toque <strong>Enviar reporte</strong>. Recibe un número, por ejemplo ALD-0012.</li>
    </ol>
    <p>Si al elegir la ubicación aparece «Ya hay pendientes abiertos aquí», revíselos: puede que el daño ya esté reportado.</p>
    <h3>Prioridades y semáforo</h3>
    <ul>
      <li><strong>Muy urgente</strong> (4 h): riesgo para personas, sin agua o energía, fuga grave, habitación fuera de servicio.</li>
      <li><strong>Urgente</strong> (24 h): afecta la comodidad o la operación, pero la habitación se puede usar.</li>
      <li><strong>Normal</strong> (72 h): daño menor que no afecta la venta.</li>
      <li><strong>Puede esperar</strong> (15 días): mejoras, pintura, detalles.</li>
    </ul>
    <p>El punto de color dice cómo va el tiempo desde que se reportó: <span className="semaforo a_tiempo">verde a tiempo</span>, <span className="semaforo por_vencer">amarillo por vencer</span> (más del 75 % del tiempo usado) y <span className="semaforo vencido">rojo vencido</span>.</p>
    <h3>Sin señal</h3>
    <p>Si no hay internet al reportar, el reporte y sus fotos quedan guardados en el celular y se envían solos cuando vuelve la señal. Arriba verá un aviso amarillo mientras tanto.</p>
    <h3>Avisos en el celular</h3>
    <p>En <strong>Avisos</strong> toque «Activar avisos». En Android funciona en Chrome. <strong>En iPhone</strong> los avisos solo llegan si agrega Logbook a la pantalla de inicio: en Safari toque <em>Compartir › Agregar a inicio</em>, abra la app desde ese ícono y active los avisos ahí. Si su celular no permite avisos, revise la campanita dentro de la app.</p>
    <h3>Instalar como app</h3>
    <p>Android: menú de Chrome › «Instalar aplicación». iPhone: Safari › Compartir › «Agregar a inicio».</p>
  </>
);

const MANUAL = {
  recepcion: (
    <>
      <p>Usted reporta daños de su motel, sigue cómo van y confirma que quedaron bien.</p>
      <h3>Verificar un arreglo</h3>
      <ol>
        <li>Cuando mantenimiento termina, le llega un aviso «Terminado: falta verificar».</li>
        <li>Abra el pendiente, mire la foto de <strong>Después</strong> junto a la de <strong>Antes</strong> y revise la habitación.</li>
        <li>Si quedó bien, toque <strong>Verificar</strong>. Si no, toque <strong>Reabrir</strong> y escriba qué falta: vuelve al mismo técnico.</li>
      </ol>
      <p>Si nadie verifica en 48 horas, el sistema lo verifica solo y lo deja anotado.</p>
      <h3>Cuenta compartida</h3>
      <p>Si varias personas usan la misma cuenta (por ejemplo <em>recepcion.aladdin</em>), al entrar el sistema pregunta «¿Quién está usando la cuenta?». Ese nombre queda en todo lo que reporte, comente o verifique, así: «Laura (Recepción Aladdin)». Al cambiar de turno, toque <strong>Cambiar</strong> en el menú, debajo del nombre de la cuenta.</p>
      <h3>Cronograma</h3>
      <p>Los mantenimientos fijos (aires, tanques, extintores, colchones…) aparecen en el tablero unos días antes. Abra la tarea, vaya activo por activo (o escanee su QR) y marque las actividades, las mediciones y el resultado. Puede hacerlo en varios días y sin señal. Cuando todos estén marcados, pulse «Terminar»: lo que quedó «No realizado» pasa solo a una tarea de reprogramación.</p>
      <h3>Activos y su QR</h3>
      <p>Cada aire, colchón, mueble, tanque o extintor tiene un código (por ejemplo ALD-AA-0012) y una etiqueta con QR. Al escanearla se abre su hoja de vida: desde ahí se reporta un daño ya ligado a ese activo y, si es de mantenimiento, se registra un mantenimiento, un traslado o un documento.</p>
      <h3>En espera</h3>
      <p>Al poner un pendiente en espera se indica de quién se espera (un proveedor del directorio o una persona) y la fecha de compromiso. Mientras está en espera, el reloj del tiempo objetivo se pausa; si la fecha de compromiso pasa, el sistema avisa.</p>
    </>
  ),
  operador: (
    <>
      <p>Usted atiende los daños de sus unidades. Todo lo suyo está en <strong>Mis tareas</strong>.</p>
      <ol>
        <li><strong>Tomar</strong>: si hay pendientes sin asignar, tómelos (quedan a su nombre).</li>
        <li><strong>Iniciar</strong>: cuando empiece el trabajo.</li>
        <li><strong>En espera</strong>: si falta un repuesto, un proveedor o una autorización. Escriba el motivo. El tiempo en espera se muestra aparte.</li>
        <li><strong>Terminar</strong>: tome la foto del arreglo y escriba qué hizo. Si usó materiales o un contratista, agréguelos con su valor.</li>
      </ol>
      <p>Use los comentarios del pendiente para registrar avances, con foto si hace falta. Si lo reabren, vuelve a sus tareas con el comentario de por qué.</p>
      <p>En <strong>Lista de chequeo</strong> puede revisar una habitación ítem por ítem: cada ítem malo crea un pendiente solo.</p>
    </>
  ),
  jefe: (
    <>
      <p>Usted organiza el trabajo del equipo y responde por los tiempos.</p>
      <ul>
        <li><strong>Tablero</strong>: use «Sin asignar» y «Vencidos». Abra un pendiente y toque <strong>Asignar</strong>.</li>
        <li><strong>Prioridad</strong>: cámbiela si el reporte no la refleja (el tiempo objetivo cambia con ella).</li>
        <li><strong>Anular</strong>: para duplicados o errores, siempre con motivo (no se borra, queda en el historial).</li>
        <li><strong>Verificar o reabrir</strong> también puede hacerlo usted.</li>
        <li><strong>Mantenimiento preventivo</strong>: programe tareas que se repiten (filtros de aires cada mes, motobombas, extintores). El sistema crea el pendiente en la fecha.</li>
        <li><strong>Equipos</strong>: hoja de vida de aires, TV, motobombas, calentadores y jacuzzis con todos sus arreglos.</li>
        <li><strong>Informes</strong>: cumplimiento, tiempos, retrabajo y desempeño por operador. Se exportan a Excel y PDF.</li>
      </ul>
      <p>Le llega un aviso por cada pendiente muy urgente y por cada pendiente que se vence (uno solo por pendiente).</p>
    </>
  ),
  admin: (
    <>
      <p>Usted ve todo lo de su motel, verifica los arreglos y maneja los usuarios de recepción.</p>
      <ul>
        <li><strong>Verificar</strong> lo terminado (o <strong>Reabrir</strong> si no quedó bien). Le llega un aviso cuando algo se termina.</li>
        <li><strong>Anular</strong> duplicados, con motivo.</li>
        <li><strong>Usuarios</strong> (Configuración): cree usuarios de recepción de su motel. La clave inicial se muestra una sola vez; la persona la cambia al entrar. Si alguien olvida la clave, use «Restablecer clave».</li>
        <li><strong>Informes</strong> de su motel y <strong>Códigos QR</strong> para pegar en las puertas.</li>
        <li><strong>Fuera de servicio</strong>: qué habitaciones no se pueden vender y desde hace cuánto.</li>
      </ul>
    </>
  ),
  gerencia: (
    <>
      <p>Usted ve todas las unidades y configura el sistema.</p>
      <ul>
        <li><strong>Configuración › Unidades</strong>: cada motel con su sigla (ALD, HOL). Al crear una se agregan sus áreas comunes.</li>
        <li><strong>Habitaciones y áreas</strong>: agregue varias de una vez (101-120). Nada se borra: se desactiva y el historial queda.</li>
        <li><strong>Usuarios</strong>: cada uno entra con un usuario libre (recepcion.aladdin, mtto.hollywood); la cédula es opcional. Las cuentas pueden ser personales o compartidas. Solo gerencia los administra (y el jefe de mantenimiento, si se habilita en Tiempos y ajustes). Después de 5 intentos fallidos el usuario se bloquea 15 minutos; restablecer la clave lo desbloquea. Desactivar quita el acceso de inmediato.</li>
        <li><strong>Fuera de servicio</strong>: un reporte con la habitación fuera de servicio queda «Muy urgente», salvo que quien reporta escriba por qué debe tener otra prioridad.</li>
        <li><strong>Importar Excel</strong>: descargue la plantilla, llénela y súbala. Muestra errores antes de guardar y no duplica.</li>
        <li><strong>Tiempos objetivo</strong> por prioridad y horas para la verificación automática.</li>
        <li><strong>Informes</strong>: abiertos, vencidos, cerrados, tiempos (promedio y mediana), cumplimiento, retrabajo, habitaciones bloqueadas, ubicaciones con más fallas, costos y desempeño por operador. Excel y PDF.</li>
        <li><strong>Auditoría</strong>: ingresos y cambios de configuración y usuarios.</li>
      </ul>
      <p>Respaldos: el servidor guarda una copia diaria de la base de datos y las fotos (las últimas 14).</p>
    </>
  ),
};

export default function Ayuda() {
  const { rol } = useApp();
  const otros = ROLES.filter((r) => r !== rol);
  return (
    <>
      <Cabecera titulo="Ayuda" sub={`Manual de ${NOMBRE_ROL[rol]}`} />
      <div className="contenido estrecho">
        <section className="panel panel-cuerpo manual">
          <h2>{NOMBRE_ROL[rol]}</h2>
          {MANUAL[rol]}
          {COMUN}
        </section>
        <h2 className="seccion-titulo">Manuales de los demás roles</h2>
        {otros.map((r) => (
          <details key={r} className="rol-ayuda"><summary>{NOMBRE_ROL[r]}</summary><div className="manual">{MANUAL[r]}</div></details>
        ))}
        <p className="tenue peq" style={{ textAlign: 'center' }}>Logbook · Ocloudev</p>
      </div>
    </>
  );
}
