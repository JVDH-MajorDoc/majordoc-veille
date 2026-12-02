#!/usr/bin/env bash
# MajorDoc — sauvegarde quotidienne de ce qui ne se recrée pas : les journées
# publiées, la mémoire des articles déjà fichés et triés, les avis des médecins
# et le config.json. Le code vient des archives GitHub ; .env reste à part,
# une clé d'API n'a rien à faire dans une copie.
#
# ATTENTION : ces copies restent sur le disque du conteneur. Elles protègent d'une
# mise à jour ratée ou d'un fichier abîmé, pas de la perte du disque. Pour ça,
# il faut une sauvegarde du conteneur côté Proxmox.

set -euo pipefail

CIBLE="${MAJORDOC_CIBLE:-/opt/majordoc}"
DOSSIER="${MAJORDOC_SAUVEGARDES:-/var/backups/majordoc}"
GARDER_JOURS="${MAJORDOC_SAUVEGARDES_JOURS:-30}"

# Une sauvegarde qui échoue en silence ne se découvre que le jour où on en a besoin.
trap 'MAJORDOC_SUJET="MajorDoc : la sauvegarde a échoué" MAJORDOC_DETAIL="Voir : journalctl -u majordoc-sauvegarde.service" bash "$CIBLE/deploy/alerte.sh"' ERR

mkdir -p "$DOSSIER"
chmod 700 "$DOSSIER"

FICHIER="$DOSSIER/majordoc-$(date +%F).tar.gz"
# data/audio pèse lourd et se régénère ; run.lock n'est qu'un verrou.
tar -czf "$FICHIER.tmp" -C "$CIBLE" \
  --exclude='site/data/audio' --exclude='data/run.lock' \
  config.json data site/data
mv "$FICHIER.tmp" "$FICHIER"

find "$DOSSIER" -maxdepth 1 -name 'majordoc-*.tar.gz' -mtime "+$GARDER_JOURS" -delete
echo "Sauvegarde : $FICHIER ($(du -h "$FICHIER" | cut -f1))"
