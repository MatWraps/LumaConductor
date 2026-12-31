"""One place for the app version and where updates come from."""

VERSION = "4.2.0"
# GitHub repository that publishes releases. Forks can point this at their own.
UPDATE_REPO = "MatWraps/LumaConductor"


def parse(version):
    """'v3.1.0-beta.2' -> ((3, 1, 0), (0, 2)); a final release sorts after its betas."""
    text = str(version).strip().lstrip("vV")
    core, _, pre = text.partition("-")
    nums = []
    for part in core.split(".")[:3]:
        digits = "".join(ch for ch in part if ch.isdigit())
        nums.append(int(digits) if digits else 0)
    while len(nums) < 3:
        nums.append(0)
    if not pre:
        return tuple(nums), (1, 0)
    digits = "".join(ch for ch in pre if ch.isdigit())
    return tuple(nums), (0, int(digits) if digits else 0)


def newer(candidate, current=VERSION):
    return parse(candidate) > parse(current)
