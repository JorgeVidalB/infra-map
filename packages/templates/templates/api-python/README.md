# nombre-pieza

API en Python con FastAPI. Necesita [uv](https://docs.astral.sh/uv/), que instala Python y las
dependencias.

```sh
uv run uvicorn app.main:app --reload --port 8080   # arrancar en http://localhost:8080
uv run pytest                                      # tests
docker build -t nombre-pieza .
```

`GET /health` responde `{"status":"ok"}`. La documentación de las rutas está en `/docs`.

Todavía no se publica en ningún sitio, y no tiene login: añádelo antes de abrir rutas con datos.
