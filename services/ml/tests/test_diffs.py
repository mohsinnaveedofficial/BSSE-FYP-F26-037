"""Patch parsing, git show splitting and the enclosing-function finder."""
from __future__ import annotations

import unittest

from opsintel_ml import diffs
from tests.helpers import PATCH_COMMENT, PATCH_ORDERS

TS_SOURCE = """import { Controller } from '@nestjs/common';

const BUG = false;

@Controller('orders')
export class OrdersController {
  @Get()
  list() {
    return { data: [] };
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    const order = find(id);
    if (!order) throw new NotFoundException(`Order ${id}`);
    if (BUG) {
      const notes = order.metadata.notes;
      return { ...order, notes };
    }
    return order;
  }
}

export function helper(x: number): number {
  return x + 1;
}
"""

PY_SOURCE = '''import os

router = object()


@router.get("/{order_id}")
def get_order(order_id: str):
    order = lookup(order_id)
    if order is None:
        raise KeyError(order_id)

    return order


class Repo:
    def find(self, key):
        return key
'''


class ParsePatch(unittest.TestCase):
    def test_line_numbers(self):
        (h,) = diffs.parse_patch(PATCH_ORDERS)
        self.assertEqual((h["old_start"], h["new_start"]), (10, 10))
        self.assertEqual(h["added"], [(11, "    if (true) {")])
        self.assertEqual(h["removed"], [(11, "    if (BUG_ENABLED) {")])
        self.assertEqual(h["changed_new_lines"], [11])
        self.assertEqual(h["header"], "export class Orders {")

    def test_appended_lines(self):
        (h,) = diffs.parse_patch(PATCH_COMMENT)
        self.assertEqual([n for n, _ in h["added"]], [42, 43])

    def test_counts_and_empty(self):
        self.assertEqual(diffs.patch_line_counts(PATCH_ORDERS), (1, 1))
        self.assertEqual(diffs.parse_patch(None), [])
        self.assertEqual(diffs.parse_patch("\\ No newline at end of file"), [])

    def test_two_hunks(self):
        patch = "@@ -1,1 +1,2 @@\n a\n+b\n@@ -50 +51 @@\n-x\n+y"
        hunks = diffs.parse_patch(patch)
        self.assertEqual([h["changed_new_lines"] for h in hunks], [[2], [51]])


class SplitGitShow(unittest.TestCase):
    def test_split(self):
        out = "\n".join([
            "diff --git a/src/a.ts b/src/a.ts",
            "index 1..2 100644",
            "--- a/src/a.ts",
            "+++ b/src/a.ts",
            "@@ -1 +1 @@",
            "-x",
            "+y",
            "diff --git a/db/new.sql b/db/new.sql",
            "new file mode 100644",
            "--- /dev/null",
            "+++ b/db/new.sql",
            "@@ -0,0 +1 @@",
            "+DROP TABLE x;",
            "diff --git a/logo.png b/logo.png",
            "Binary files a/logo.png and b/logo.png differ",
        ])
        files = diffs.split_git_show(out)
        self.assertEqual([(f["filename"], f["status"]) for f in files],
                         [("src/a.ts", "modified"), ("db/new.sql", "added"), ("logo.png", "modified")])
        self.assertEqual(files[0]["patch"], "@@ -1 +1 @@\n-x\n+y")
        self.assertIsNone(files[2]["patch"])


class EnclosingFunction(unittest.TestCase):
    def test_typescript_method(self):
        fn = diffs.enclosing_function(TS_SOURCE, "src/orders.controller.ts", 17)
        self.assertEqual(fn["name"], "OrdersController.findOne")
        self.assertEqual((fn["start"], fn["end"]), (13, 21))

    def test_typescript_other_method_and_function(self):
        self.assertEqual(diffs.enclosing_function(TS_SOURCE, "x.ts", 9)["name"], "OrdersController.list")
        self.assertEqual(diffs.enclosing_function(TS_SOURCE, "x.ts", 25)["name"], "helper")

    def test_typescript_outside(self):
        self.assertIsNone(diffs.enclosing_function(TS_SOURCE, "x.ts", 3))

    def test_python(self):
        fn = diffs.enclosing_function(PY_SOURCE, "app/routes/orders.py", 10)
        self.assertEqual(fn["name"], "get_order")
        self.assertEqual((fn["start"], fn["end"]), (7, 12))
        self.assertEqual(diffs.enclosing_function(PY_SOURCE, "a.py", 17)["name"], "Repo.find")
        self.assertIsNone(diffs.enclosing_function(PY_SOURCE, "a.py", 3))


if __name__ == "__main__":
    unittest.main()
