FROM ubuntu:22.04

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update \
    && apt-get install --no-install-recommends -y \
       ca-certificates \
       libglpk-dev \
       glpk-utils \
       coinor-libcbc-dev \
       coinor-cbc \
       libprotobuf-dev \
       libzip-dev \
       protobuf-compiler \
       make \
       cmake \
       g++ \
    && rm -rf /var/lib/apt/lists/*

COPY . /loom

RUN cd /loom \
    && rm -rf build \
    && mkdir build \
    && cd build \
    && cmake .. \
    && make -j"$(nproc)" install

ENV PATH="${PATH}:/loom/build"
WORKDIR /data
CMD ["octi", "-h"]
