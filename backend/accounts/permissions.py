"""
The discount-override capability.

Unlike the plant/ledger permission classes, is_staff alone deliberately does
NOT pass here: any staff member can bill, but only specifically trusted staff
may move money off the automatically-applied discount. Grant the permission
per staff user (user_permissions or a group) exactly as the plant and ledger
permissions are granted; superusers pass has_perm() implicitly.
"""


def user_can_override_discount(user):
    return bool(
        user
        and user.is_authenticated
        and (user.is_superuser or user.has_perm('accounts.can_override_discount'))
    )


def _staff_receipt_flag(user, field):
    """
    Resolve receipt capability for any signed-in user.

    Superusers and full admins always hold both rights. Accounts managed under
    Staff / Rider Management (`delivery_boy` or `staff`) follow the dynamic
    boolean flags saved on UserProfile so admins can grant or revoke receipt
    printing/sharing per account at any time. Customers always return False.
    """
    if not (user and user.is_authenticated):
        return False
    if user.is_superuser:
        return True
    profile = getattr(user, 'profile', None)
    user_type = getattr(profile, 'user_type', None)
    if user_type in ('delivery_boy', 'staff'):
        return bool(getattr(profile, field, False))
    if user.is_staff or user_type == 'admin':
        return True
    return False


def user_can_print_receipt(user):
    return _staff_receipt_flag(user, 'can_print_receipt')


def user_can_share_receipt(user):
    return _staff_receipt_flag(user, 'can_share_receipt')


def user_can_view_customer_history(user, delivery_settings=None):
    """
    Resolve whether the user may view and tell a customer's remaining previous
    balance and past order details.

    - Superusers and full admins: always True.
    - Non-rider staff (`user_type == 'staff'`): per-account `can_view_customer_history`.
    - Riders (`user_type == 'delivery_boy'`): requires BOTH the global
      `DeliverySettings.rider_can_view_customer_history` master switch AND the
      per-rider `profile.can_view_customer_history` flag.
    - Customers: always False.
    """
    if not (user and user.is_authenticated):
        return False
    if user.is_superuser:
        return True
    profile = getattr(user, 'profile', None)
    user_type = getattr(profile, 'user_type', None)
    if user_type == 'delivery_boy':
        if not getattr(profile, 'can_view_customer_history', True):
            return False
        if delivery_settings is None:
            from orders.models import DeliverySettings
            delivery_settings = DeliverySettings.load()
        return bool(getattr(delivery_settings, 'rider_can_view_customer_history', True))
    if user_type == 'staff':
        return bool(getattr(profile, 'can_view_customer_history', True))
    if user.is_staff or user_type == 'admin':
        return True
    return False
