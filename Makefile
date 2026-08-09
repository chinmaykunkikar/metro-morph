CITY ?= bengaluru
GRIDS ?= octilinear orthoradial hexalinear ortholinear
PY ?= python3
OUT := data/out

.PHONY: all image fetch graph octi natural preview clean

all: octi preview

image:
	docker build -f pipeline/loom.Dockerfile -t loom-local vendor/loom

fetch:
	$(PY) pipeline/fetch_osm.py $(CITY)

graph: fetch
	$(PY) pipeline/osm2graph.py $(CITY)

octi:
	./pipeline/run_octi.sh $(CITY)

natural:
	./pipeline/run_natural.sh $(CITY)

preview:
	$(PY) pipeline/preview.py $(OUT)/$(CITY)-geo.json $(OUT)/$(CITY)-geographic.svg "$(CITY) — geographic"
	@for g in $(GRIDS); do \
		if [ -s "$(OUT)/$(CITY)-$$g-layout.json" ]; then \
			$(PY) pipeline/preview.py "$(OUT)/$(CITY)-$$g-layout.json" "$(OUT)/$(CITY)-$$g.svg" "$(CITY) — $$g"; \
		fi; \
	done

clean:
	rm -f $(OUT)/$(CITY)-*.json $(OUT)/$(CITY)-*.svg $(OUT)/$(CITY)-*.log
