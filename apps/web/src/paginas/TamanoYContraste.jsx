// "Tamaño y contraste en su teléfono" (Fase 8.3), dentro del detalle de la persona.
// Con lectura se ve el nivel; con gestion_completa también se cambia. Un cambio
// desde el panel siempre cuenta como ajuste manual (auth lo fuerza), llega al
// teléfono en la próxima sincronización y la persona siempre puede revertirlo
// desde su pantalla. El panel no muestra el "por qué" de las sugerencias: las
// señales del motor no salen del teléfono.
import { useState } from 'react';
import { mensajeDeError, NIVELES, NIVELES_ORDEN, nivelDePerfil, perfilDeNivel } from '@rv/client';
import { useEndpoints } from '../servicios-contexto';
import { useDatos } from '../useDatos';
import { fechaHora } from '../formato';
import { Boton, Mensaje, Opciones } from '../ui/componentes';

const OPCIONES = NIVELES_ORDEN.map((n) => ({ valor: n, etiqueta: NIVELES[n].nombre }));
const porcentaje = (escala) => `${Math.round(Number(escala) * 100)} %`;

export function TamanoYContraste({ adultoId, nombre, gestiona }) {
  const endpoints = useEndpoints();
  const { datos: perfil, error, cargando, recargar } = useDatos(() => endpoints.perfilAccesibilidadDe(adultoId), [endpoints, adultoId]);
  const [elegido, setElegido] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [errorGuardar, setErrorGuardar] = useState(null);
  const [aviso, setAviso] = useState(null);

  const actual = perfil ? nivelDePerfil(perfil) : null;
  const seleccion = elegido ?? actual;

  async function guardar() {
    if (!seleccion || seleccion === actual) return;
    if (!window.confirm(`¿Cambiar el tamaño y contraste del teléfono de ${nombre} a "${NIVELES[seleccion].nombre}"? ${nombre} puede volver a cambiarlo cuando quiera.`)) return;
    setGuardando(true);
    setErrorGuardar(null);
    setAviso(null);
    try {
      await endpoints.guardarPerfilAccesibilidadDe(adultoId, perfilDeNivel(seleccion, { ajusteManual: true }));
      setElegido(null);
      setAviso(`Listo. Le llega a su teléfono la próxima vez que se conecte.`);
      await recargar();
    } catch (err) {
      setErrorGuardar(mensajeDeError(err));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <section aria-labelledby="titulo-accesibilidad" className="tarjeta">
      <h2 id="titulo-accesibilidad">Tamaño y contraste en su teléfono</h2>
      {cargando && !perfil ? <p role="status">Cargando…</p> : null}
      {error ? <Mensaje>{error}</Mensaje> : null}
      {perfil ? (
        <>
          <p>Nivel actual: <strong>{NIVELES[actual].nombre}</strong>. {NIVELES[actual].descripcion}</p>
          <ul className="lista">
            <li>Letra: {porcentaje(perfil.escala_fuente)} del tamaño de la app</li>
            <li>Contraste: {perfil.nivel_contraste === 'alto' ? 'alto' : 'normal'}</li>
            <li>Botones: {NIVELES[actual].toque_minimo} dp como mínimo{perfil.densidad === 'amplia' ? ', con más espacio entre ellos' : ''}</li>
          </ul>
          <p className="suave">
            {perfil.ajuste_manual
              ? 'Se eligió a mano (en su teléfono o desde el panel), así que la app no le sugiere otros cambios.'
              : 'La app puede sugerirle un tamaño mayor si nota que le cuesta; siempre decide la persona.'}
            {perfil.updated_at ? ` Último cambio: ${fechaHora(perfil.updated_at)}.` : ''}
          </p>
          <p><strong>{nombre} siempre puede volver a cambiarlo desde su teléfono</strong>, en "Tamaño y contraste".</p>

          {gestiona ? (
            <>
              <Opciones etiqueta="Cambiar el nivel" nombre="nivel-accesibilidad" opciones={OPCIONES} valor={seleccion} onChange={setElegido} />
              <Mensaje>{errorGuardar}</Mensaje>
              <Mensaje tipo="ok">{aviso}</Mensaje>
              <Boton onClick={guardar} cargando={guardando} disabled={seleccion === actual}>Guardar nivel</Boton>
            </>
          ) : (
            <p className="suave">Con tu permiso de lectura podés verlo, pero no cambiarlo.</p>
          )}
        </>
      ) : null}
    </section>
  );
}
