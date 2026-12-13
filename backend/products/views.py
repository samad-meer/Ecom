from rest_framework import viewsets, permissions
from .models import Product, Category
from .serializers import ProductSerializer, CategorySerializer
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework.filters import SearchFilter

from activities.service import log as activity_log


class LoggedWritesMixin:
    """Record every catalogue change in the activity log ('product' tab)."""
    log_noun = ''
    # Fields worth naming when they change; the rest are noted only as edited.
    watched_fields = ()

    def _log(self, action, obj, details=None, pk=None):
        activity_log(
            self.request.user, 'product', f'{self.log_noun} {action}',
            target_type=self.log_noun.lower(), target_id=pk or obj.pk,
            target_label=str(getattr(obj, 'name', obj))[:250],
            details=details or {},
        )

    def perform_create(self, serializer):
        self._log('Added', serializer.save())

    def perform_update(self, serializer):
        before = {f: getattr(serializer.instance, f, None) for f in self.watched_fields}
        obj = serializer.save()
        changes = {
            f: f'{before[f]} → {getattr(obj, f, None)}'
            for f in self.watched_fields
            if before[f] != getattr(obj, f, None)
        }
        self._log('Updated', obj, changes)

    def perform_destroy(self, instance):
        pk = instance.pk
        instance.delete()  # logged after, so a refused delete leaves no false record
        self._log('Deleted', instance, pk=pk)


class IsStaffOrReadOnly(permissions.BasePermission):
    """Allow anyone to read; only staff can write."""
    def has_permission(self, request, view):
        if request.method in permissions.SAFE_METHODS:
            return True
        return bool(request.user and request.user.is_authenticated and request.user.is_staff)


class CategoryViewSet(LoggedWritesMixin, viewsets.ModelViewSet):
    """Category CRUD. Staff see every category, everyone else only active ones.

    Staff need the full list to manage it — a hidden category has to stay
    reachable to be renamed or switched back on. Pass `?all=true` as staff to
    be explicit; it is the default for staff either way.
    """
    queryset = Category.objects.all().order_by('name')
    serializer_class = CategorySerializer
    permission_classes = [IsStaffOrReadOnly]
    log_noun = 'Category'
    watched_fields = ('name', 'is_active')

    def get_queryset(self):
        qs = Category.objects.all().order_by('name')
        user = self.request.user
        if user and user.is_authenticated and user.is_staff:
            # The product form asks for active-only so a retired category is
            # not offered on new products; the manager screen omits the flag.
            if self.request.query_params.get('active') == 'true':
                return qs.filter(is_active=True)
            return qs
        return qs.filter(is_active=True)


class ProductViewSet(LoggedWritesMixin, viewsets.ModelViewSet):
    serializer_class = ProductSerializer
    permission_classes = [IsStaffOrReadOnly]
    log_noun = 'Product'
    watched_fields = ('name', 'price', 'is_active', 'is_refill', 'category_id')
    filter_backends = [DjangoFilterBackend, SearchFilter]
    filterset_fields = ['category', 'is_active', 'is_refill']
    search_fields = ['name', 'description']

    def get_queryset(self):
        # Staff see all products (including inactive); customers see only active.
        # Refills are always ordered on top (-is_refill).
        # The serializer nests each product's image gallery: prefetch it, or
        # the shop's first screen pays one query per product.
        if self.request.user and self.request.user.is_authenticated and self.request.user.is_staff:
            return Product.objects.select_related('category').prefetch_related('images').order_by('-is_refill', '-created_at')
        return Product.objects.filter(is_active=True).select_related('category').prefetch_related('images').order_by('-is_refill', '-created_at')
