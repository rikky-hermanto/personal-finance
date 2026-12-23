FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt .
# --no-deps: the lock is complete, and it leaves out orjson on purpose (see pyproject.toml).
RUN pip install --no-cache-dir --no-deps --require-hashes -r requirements.txt

COPY app/ ./app/

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
