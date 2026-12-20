# site-cloner-api (v3)

API que clona sitios web usando perfectclone (github.com/eshaangulati123/rea-website).

- `POST /clone` con `{ "url": "https://..." }` -> `{ id, status }`
- `GET /jobs/:id` -> estado
- `GET /jobs/:id/zip` -> ZIP del sitio clonado
- `/` -> página de prueba (misma URL que la API)

Variables en Railway: `API_KEY` (obligatoria), `DATA_DIR=/data` (con Volume), `MAX_PAGES` (por defecto 200).

perfectclone respeta robots.txt y quita trackers por defecto.
