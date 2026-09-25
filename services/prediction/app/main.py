from fastapi import FastAPI

app = FastAPI(title="recordatorio-vital-prediction")

SERVICE = "prediction"


@app.get("/health")
def health():
    return {"service": SERVICE, "status": "ok"}


# TODO: endpoints del servicio "prediction"
