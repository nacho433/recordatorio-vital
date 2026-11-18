// Acompañantes del adulto mayor: aceptar invitaciones (eligiendo el permiso) y quitar acceso.
// El adulto mayor decide quién lo acompaña y qué puede hacer (autonomía).
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, Stack } from 'expo-router';
import { endpoints } from '../../services';
import { mensajeDeError } from '@rv/client';
import { Boton, Mensaje, Opciones, Pantalla, Parrafo, Titulo } from '../../ui/components';
import { useEstilos } from '../../ui/tema';
import { useAuth } from '@rv/client/react';
import { PermisoAcompanante } from '../../ubicacion/PermisoAcompanante';
import { TEXTO_EMERGENCIA, TEXTO_UBICACION } from '../../ubicacion/textos';

const PERMISOS = [
  { valor: 'lectura', etiqueta: 'Solo puede ver' },
  { valor: 'gestion_completa', etiqueta: 'Puede ayudarme a cargar' },
];

function Invitacion({ rel, onListo, onError }) {
  const [permiso, setPermiso] = useState(rel.nivel_permiso);
  const styles = useEstilos(crearEstilos);
  return (
    <View style={styles.tarjeta}>
      <Text style={styles.nombre}>{rel.cuidador_nombre}</Text>
      <Parrafo>Quiere acompañarte.</Parrafo>
      <Opciones etiqueta="¿Qué puede hacer?" opciones={PERMISOS} valor={permiso} onChange={setPermiso} />
      <Boton titulo="Aceptar" variante="exito" onPress={() => endpoints.acceptRelationship(rel.id, permiso).then(onListo, onError)} />
      <Boton titulo="Rechazar" variante="peligro" onPress={() => endpoints.revokeRelationship(rel.id).then(onListo, onError)} />
    </View>
  );
}

export default function Vinculos() {
  const styles = useEstilos(crearEstilos);
  const { user } = useAuth();
  const [rels, setRels] = useState([]);
  const [error, setError] = useState(null);

  const cargar = useCallback(async () => {
    try {
      setRels(await endpoints.relationships());
      setError(null);
    } catch (err) {
      setError(mensajeDeError(err));
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);
  const onError = (err) => setError(mensajeDeError(err));

  const pendientes = rels.filter((r) => r.estado === 'pendiente');
  const activos = rels.filter((r) => r.estado === 'activo');

  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Mis acompañantes' }} />
      <Titulo>Mis acompañantes</Titulo>
      <Mensaje>{error}</Mensaje>
      {pendientes.map((r) => <Invitacion key={r.id} rel={r} onListo={cargar} onError={onError} />)}
      {activos.length === 0 && pendientes.length === 0 ? (
        <Parrafo>Todavía nadie te acompaña. Pedile a tu familiar que te invite desde su app con tu email.</Parrafo>
      ) : null}
      {activos.map((r) => (
        <View key={r.id} style={styles.tarjeta}>
          <Text style={styles.nombre}>{r.cuidador_nombre}</Text>
          <Parrafo>{PERMISOS.find((p) => p.valor === r.nivel_permiso)?.etiqueta}</Parrafo>
          {/* Fase 6U.4b: consentimiento de ubicación por acompañante, con su procedencia */}
          <PermisoAcompanante
            rel={r}
            usuarioId={user?.id}
            onCambiar={(puede) => endpoints.cambiarPermisoUbicacion(r.id, puede).then(cargar, onError)}
          />
          <Boton titulo="Quitar acceso" variante="peligro" onPress={() => endpoints.revokeRelationship(r.id).then(cargar, onError)} />
        </View>
      ))}
      {/* Fase 6U.4: transparencia (U9) y permiso "todo el tiempo", auditoría y diagnóstico */}
      {activos.length > 0 ? (
        <>
          <Parrafo suave>{TEXTO_UBICACION}</Parrafo>
          <Parrafo suave>{TEXTO_EMERGENCIA}</Parrafo>
          <Boton titulo="Mi ubicación" variante="secundario" onPress={() => router.push('/ubicacion')} />
        </>
      ) : null}
    </Pantalla>
  );
}

const crearEstilos = ({ colors, font, bordeAncho }) => StyleSheet.create({
  tarjeta: { borderRadius: 14, padding: 16, gap: 10, backgroundColor: colors.tarjeta, borderWidth: bordeAncho - 1, borderColor: colors.bordeTarjeta },
  nombre: { fontSize: font.grande, fontWeight: '700', color: colors.texto },
});
