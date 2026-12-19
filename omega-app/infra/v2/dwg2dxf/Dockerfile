# Convertitore DWG -> DXF per il visualizzatore dei disegni della 2.0: LibreDWG (GNU, licenza GPL v3).
# Gira come programma separato, chiamato dal programma della 2.0: non è unito al suo codice.
# Si compila una volta sul server con installa-dwg2dxf.sh; il risultato è un solo file, statico.
FROM alpine:3.23 AS build
ARG VERSIONE=0.15
ARG SHA256=0be320387464f1ef272cd0fdfe89ef3cebe2f9e01de53371a98e4baf6e7784ac
RUN apk add --no-cache build-base curl xz gnupg pkgconf python3
WORKDIR /src
RUN curl -fsSLo l.tar.xz https://ftp.gnu.org/gnu/libredwg/libredwg-${VERSIONE}.tar.xz \
 && curl -fsSLo l.tar.xz.sig https://ftp.gnu.org/gnu/libredwg/libredwg-${VERSIONE}.tar.xz.sig \
 && curl -fsSLo gnu-keyring.gpg https://ftp.gnu.org/gnu/gnu-keyring.gpg \
 && echo "${SHA256}  l.tar.xz" | sha256sum -c - \
 && gpg --batch --no-default-keyring --keyring ./gnu-keyring.gpg --verify l.tar.xz.sig l.tar.xz \
 && tar -xJf l.tar.xz --strip-components=1
# Un file alla volta e -O1: alcuni file generati (out_dxfb.c) con -O2 in parallelo esauriscono i 2 GB del server.
RUN ./configure --disable-bindings --disable-shared --enable-static --disable-werror CFLAGS="-O1 -g0" LDFLAGS=-static \
 && make -j1 -C src \
 && make -j1 -C programs dwg2dxf \
 && strip programs/dwg2dxf \
 && ./programs/dwg2dxf --version

FROM scratch
COPY --from=build /src/programs/dwg2dxf /dwg2dxf
