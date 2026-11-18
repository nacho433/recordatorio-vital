# Consideraciones éticas

> Fuente para la sección de consideraciones éticas de la tesina. Reúne los criterios éticos que el sistema aplica por diseño. Se completa a medida que avanzan las fases.

## 1. Principios generales
- **El sistema nunca diagnostica** (regla 7.1): no interpreta clínicamente, no sugiere dosis ni decide cuándo consultar. Ante una tendencia de presión, solo sugiere consultar a un profesional.
- **Autonomía del adulto mayor:** el sistema acompaña, no vigila. La persona decide qué permisos da a cada acompañante y puede retirarlos.
- **Datos de salud aislados y cifrados** (regla 7.4), con acceso restringido y la superficie mínima.
- **Consentimiento informado y anonimización** en el instrumento del piloto (`docs/instrumento-piloto.md`).
- **Validación sin participantes reales:** el modelo se entrenó con datos sintéticos (regla 7.8) y las pruebas las hizo el autor.

## 2. Ubicación del teléfono (Fase 6U, `docs/fase-6u-ubicacion.md`)
**Consentimiento por acompañante:**
- La ubicación a pedido y la última ubicación conocida requieren el permiso "Puede ver mi ubicación", que se da a cada acompañante por separado.
- Queda registrado quién lo dio y cuándo: la propia persona, o un acompañante con `gestion_completa` que la asiste. Esa procedencia es visible.
- Encuadre normativo: la Ley 25.326 exige el consentimiento libre, expreso e informado del titular y trata los datos de salud como sensibles.

**Revocación con la autonomía primero:**
- La persona siempre puede retirar el permiso, sin depender de nadie, y la revocación vale al instante.
- **Trade-off asumido:** la función la puede desactivar la propia persona a la que busca proteger, incluso alguien con deterioro cognitivo, justo en el caso de deambulación.
- **Variante "apoyo protegido"** (trabajo futuro, no implementada): la revocación requeriría a quien asiste. Sería una configuración de despliegue para contextos con un apoyo formal (art. 43 del Código Civil y Comercial) o una indicación profesional, no una decisión de la familia por su cuenta.

**Transparencia:**
- Cada consulta a pedido le avisa a la persona: "Juan consultó tu ubicación".
- La persona ve la lista de quién la consultó y cuándo.

**Minimización:**
- Se guarda una sola posición por persona (la más reciente), cifrada, sin historial de recorridos.
- La ubicación nunca viaja por el bus de eventos.
- El mapa se abre solo con un clic explícito del acompañante.
- La app deja de actualizar la última ubicación cuando ningún acompañante tiene el permiso.

**Excepción de emergencia (explícita):**
- En una **caída o un pedido de ayuda**, la ubicación del momento se comparte con todos los acompañantes con vínculo activo, **aunque la persona no haya activado el permiso**.
- **Justificación:** en una caída la persona puede no poder decir dónde está, y encontrarla es el propósito del aviso. La excepción es acotada: solo la ubicación de ese momento, solo en el registro de esa caída y solo para quienes ya la acompañan.
- **Transparencia:** la app se lo explica a la persona antes de que use el botón de ayuda y en "Mis acompañantes".
- **Trabajo futuro:** un opt-out total de compartir la ubicación en emergencias, con una advertencia clara de lo que se pierde.

**Límite: mejor esfuerzo, nunca una garantía:**
- Con la app cerrada, la ubicación del teléfono es de **mejor esfuerzo**. Android puede demorar o no entregar el aviso que la pide (Doze, el ahorro de batería de Samsung, la app restringida), y el teléfono puede estar apagado, sin señal o sin batería.
- **El respaldo es la última ubicación conocida, con su hora**, para que el acompañante sepa cuán vieja es.
- **No puede ser el único resguardo de una persona que deambula.** Es un apoyo para el acompañante, no un sistema de localización de emergencia. Tampoco reemplaza las medidas de cuidado ni los servicios de emergencia.
- La app se lo dice a la persona en "Mi ubicación".

**Estado de la validación (nota para la tesina):**
- La respuesta con la app cerrada está **implementada pero NO medida en un dispositivo**.
- La prueba de confiabilidad en el Galaxy A52 (`docs/fase-6u-ubicacion.md` §6 bis) queda pendiente para la compilación conjunta, igual que los checklists 6R.5 y 6R.6.
- **Hasta entonces, la tesina no puede afirmar tiempos ni tasas de respuesta.** Solo puede afirmar el diseño, las pruebas automatizadas y la prueba de punta a punta contra el backend con un teléfono simulado.
