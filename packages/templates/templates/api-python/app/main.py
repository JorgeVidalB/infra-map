from fastapi import FastAPI

app = FastAPI(title="nombre-pieza")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
