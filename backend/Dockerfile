FROM docker.m.daocloud.io/library/python:3.13-alpine

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir --index-url https://mirrors.aliyun.com/pypi/simple/ -r requirements.txt
RUN addgroup -S -g 10001 cashbook \
    && adduser -S -D -H -u 10001 -G cashbook cashbook
COPY . .
RUN mkdir -p /data && chown -R cashbook:cashbook /data /app
USER cashbook
EXPOSE 8000
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips=*"]
