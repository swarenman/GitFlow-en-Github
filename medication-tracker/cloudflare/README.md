# Servidor de farmacias (Cloudflare Worker)

La app no puede consultar las farmacias directamente desde el teléfono (los sitios lo bloquean).
Este pequeño servidor gratuito lo hace por ella:

- **Precios** de los medicamentos de una receta (`/?q=`).
- **Marcas vendidas en Chile** para identificar la caja desde la foto (`/productos`, `/detalle`),
  con registro ISP, principio activo, concentración y la **foto del envase** (`/imagen`).

| Farmacia   | Precio en la app | Cómo                                        |
|------------|------------------|---------------------------------------------|
| Dr. Simi   | ✅               | Búsqueda pública del catálogo (VTEX)         |
| Ahumada    | ✅               | Página de resultados de búsqueda             |
| Cruz Verde | 🔗 solo enlace   | —                                           |
| Salcobrand | 🔗 solo enlace   | —                                           |

## Publicarlo (≈ 10 minutos, gratis)

1. Entra a <https://dash.cloudflare.com/sign-up> y crea una cuenta (correo + contraseña). Confirma el correo.
2. En el menú izquierdo: **Compute (Workers)** → **Workers & Pages** → botón **Create**.
3. Elige **Start with Hello World!** (o "Create Worker").
4. Ponle de nombre `precios-botiquin` y presiona **Deploy**.
5. Presiona **Edit code**. Borra todo el código de `worker.js`.
6. Copia el contenido de [`precios-worker.js`](./precios-worker.js) (en GitHub: botón **Raw** →
   seleccionar todo → copiar) y pégalo en el editor.
7. Presiona **Deploy** (arriba a la derecha).
8. Copia la dirección del worker, por ejemplo `https://precios-botiquin.tu-usuario.workers.dev`.
   Si la abres en el navegador debe decir *"Servidor de precios de Mi Botiquín"*.
9. En la app: **Ajustes → Precios en farmacias** → pega la dirección → **Guardar**.
   Debe aparecer *"Conectado: paracetamol desde $…"*.

El plan gratuito de Cloudflare permite 100.000 consultas al día; los resultados se guardan en caché
1 hora.

## Actualizar el código

Cuando el código cambie, abre tu worker en Cloudflare → **Edit code** → borra todo → pega la versión
nueva → **Deploy**. La dirección no cambia, así que no hay que tocar nada en la app.

## Si publicas la app en otra dirección

Agrega tu dirección a `ALLOWED_ORIGINS` al inicio de `precios-worker.js` y vuelve a hacer **Deploy**.

## Si deja de mostrar precios

Las farmacias pueden cambiar su sitio. La app sigue mostrando los botones para buscar en cada
farmacia; avísame para ajustar el lector.
