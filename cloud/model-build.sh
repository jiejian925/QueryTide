set -eu
python ci/contracts.py models
cp release.json hosted/_models.json
python snapshots.py .querytide/replicas
cp .querytide/replicas/sources.json hosted/_replicas.json
