# nombre-pieza

API en Go con Gin. Necesita Go 1.27 o posterior.

```sh
go run .        # arrancar en http://localhost:8080
go test ./...   # tests
docker build -t nombre-pieza .
```

`GET /health` responde `{"status":"ok"}`. El puerto se cambia con la variable `PORT`.

Todavía no se publica en ningún sitio, y no tiene login: añádelo antes de abrir rutas con datos.
