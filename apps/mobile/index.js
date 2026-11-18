// Entrada de la app (Fase 6U.4a). Las tareas de fondo se definen ANTES que
// expo-router: con la app cerrada, Android carga el bundle sin montar la UI
// (headless) y solo corre lo que se evalúa al cargar este archivo. Así lo pide
// la documentación de expo-notifications (registerTaskAsync) y de expo-task-manager.
import './src/sync/tareas';
import 'expo-router/entry';
