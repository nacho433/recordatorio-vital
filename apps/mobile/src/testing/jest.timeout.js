// Timeout global de los tests de la app: 20 s en lugar de los 5 s por defecto.
//
// Por qué: el PRIMER test de cada archivo de pantalla paga el arranque en frío
// de Jest (transformar módulos y el primer render de React Native). Con una
// compilación de Gradle corriendo en paralelo (la app nativa o el reloj), la
// CPU queda ocupada y ese primer test superaba los 5 s. Se vio en la 6R.2b:
// tests distintos según la corrida, siempre el primero de su archivo, todos por
// timeout, y 204 de 204 en verde sin la compilación. Era ambiental, no una carrera.
//
// SALVEDAD: si un test da timeout SIN una compilación concurrente, es un cuelgue
// real (una promesa que nunca se resuelve, un waitFor que nunca se cumple) y hay
// que investigarlo, no subir este número.
jest.setTimeout(20000);
