# Pruebas de Rendimiento VULPIARE (k6)

Esta carpeta contiene los 4 escenarios estándar de pruebas de rendimiento con [k6](https://k6.io/):

- **`load.js` (Carga):** 15 usuarios virtuales sostenidos durante 1 minuto (uso diario normal).
- **`spike.js` (Picos):** salto súbito de 5 a 60 usuarios virtuales simulando el pico del día 10 tras el aviso push de vencimiento.
- **`stress.js` (Estrés):** escalado progresivo (20 → 40 → 80 → 120 VUs) para detectar el límite de concurrencia de la API y el pool de Supabase.
- **`soak.js` (Resistencia):** 15 usuarios virtuales sostenidos durante 10 minutos para detectar degradación o fugas de conexiones.

## Ejecución local

```bash
# Contra backend local (schema=dev)
k6 run -e BASE_URL=http://localhost:3001 -e TEST_STUDENT_DNI=52041890 perf/k6/load.js

# Prueba de picos contra entorno develop/preview
k6 run -e BASE_URL=https://<tu-url-develop>.vercel.app -e TEST_STUDENT_DNI=52041890 perf/k6/spike.js
```

## Ejecución desde GitHub Actions

Ir a **Actions → Performance Tests (k6) → Run workflow**, elegir el escenario (`load`, `spike`, `stress` o `soak`) y la URL objetivo (se recomienda ejecutar `stress` y `soak` contra el entorno `develop`).
