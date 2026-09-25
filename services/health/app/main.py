from fastapi import FastAPI

app = FastAPI(title="recordatorio-vital-health")

SERVICE = "health"


@app.get("/health")
def health():
    return {"service": SERVICE, "status": "ok"}


# TODO: endpoints del servicio "health"
