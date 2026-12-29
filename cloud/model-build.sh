set -eu
python ci/contracts.py models
python ci/bundle.py models
cp studio.json hosted/_studio.json
cp release.json hosted/_models.json
python snapshots.py .querytide/replicas
cp .querytide/replicas/sources.json hosted/_replicas.json
cp .querytide/replicas/names.json hosted/_names.json
