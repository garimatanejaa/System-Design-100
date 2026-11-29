# syntax=docker/dockerfile:1
FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
# Pure-Go SQLite driver: no cgo, so the binary runs on a static base image.
# The seed catalogue (seed/seed.sql) is embedded in the binary.
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/archetype-server ./cmd/archetype-server \
 && mkdir -p /out/data

# The runtime image runs as root on purpose. Railway mounts volumes owned by
# root, so a non-root user (such as distroless :nonroot) cannot create the
# SQLite file on /data. The container is isolated and the process only serves
# HTTP and writes /data, so root here is the simplest setup that works.
FROM gcr.io/distroless/static-debian12
COPY --from=build /out/archetype-server /archetype-server
COPY --from=build /out/data /data
ENV ADDR=:8080 DB_PATH=/data/archetype.db
EXPOSE 8080
ENTRYPOINT ["/archetype-server"]
