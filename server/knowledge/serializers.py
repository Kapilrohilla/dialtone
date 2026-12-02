from rest_framework import serializers

from .models import KnowledgeDocument, KnowledgeRevision


def _name(user):
    return (user.get_full_name() or user.email or user.username) if user else None


class KnowledgeListSerializer(serializers.ModelSerializer):
    current_revision = serializers.SerializerMethodField()
    used_by = serializers.SerializerMethodField()
    agents = serializers.SerializerMethodField()
    size = serializers.SerializerMethodField()
    edited_by = serializers.SerializerMethodField()

    class Meta:
        model = KnowledgeDocument
        fields = ["id", "kind", "title", "updated_at", "current_revision", "used_by", "agents", "size", "edited_by"]

    def _current(self, obj):
        if not hasattr(obj, "_current_rev"):
            obj._current_rev = obj.revisions.select_related("edited_by").order_by("-number").first()
        return obj._current_rev

    def get_current_revision(self, obj):
        cur = self._current(obj)
        return cur.number if cur else 0

    def get_agents(self, obj):
        """The agents that are not archived and link this document, by name."""
        agents = [a for a in obj.agents.all() if a.status != "archived"]
        return [{"id": a.id, "name": a.name} for a in sorted(agents, key=lambda a: (a.name.lower(), a.id))]

    def get_size(self, obj):
        """Words in the current text; for a FAQ, its number of questions."""
        if obj.kind == KnowledgeDocument.FAQ:
            count = getattr(obj, "entry_count", None)
            return obj.faq_entries.count() if count is None else count
        cur = self._current(obj)
        return len(cur.body_md.split()) if cur else 0

    def get_edited_by(self, obj):
        cur = self._current(obj)
        return _name(cur.edited_by) if cur else None

    def get_used_by(self, obj):
        """Non-archived agents linking this document (annotated by the list view)."""
        count = getattr(obj, "used_by_count", None)
        if count is None:
            count = obj.agents.exclude(status="archived").count()
        return count


class KnowledgeDetailSerializer(KnowledgeListSerializer):
    body_md = serializers.SerializerMethodField()

    class Meta(KnowledgeListSerializer.Meta):
        fields = KnowledgeListSerializer.Meta.fields + ["body_md"]

    def get_body_md(self, obj):
        cur = self._current(obj)
        return cur.body_md if cur else ""


class KnowledgeWriteSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(choices=[KnowledgeDocument.DOC, KnowledgeDocument.FAQ], required=False)
    title = serializers.CharField(max_length=200, required=False)
    body_md = serializers.CharField(allow_blank=True, required=False, trim_whitespace=False)


class RevisionSerializer(serializers.ModelSerializer):
    edited_by = serializers.SerializerMethodField()

    class Meta:
        model = KnowledgeRevision
        fields = ["number", "edited_by", "created_at"]

    def get_edited_by(self, obj):
        return _name(obj.edited_by)


class RevisionDetailSerializer(RevisionSerializer):
    class Meta(RevisionSerializer.Meta):
        fields = RevisionSerializer.Meta.fields + ["body_md"]
