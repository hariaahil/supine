import ast
import unittest
from pathlib import Path


class LocalLibraryApiDefinitionTests(unittest.TestCase):
    def test_worker_server_compiles_and_registers_authenticated_library_routes(self):
        server_path = Path(__file__).parents[1] / "frameforge" / "server.py"
        source = server_path.read_text(encoding="utf-8")
        tree = ast.parse(source, filename=str(server_path))
        compile(tree, str(server_path), "exec")

        expected = {
            ("GET", "/library"),
            ("POST", "/library/folders"),
            ("POST", "/library/location"),
            ("POST", "/library/upload"),
            ("PATCH", "/library/files"),
            ("DELETE", "/library/files"),
            ("GET", "/library/download"),
        }
        found = set()
        for node in tree.body:
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            for decorator in node.decorator_list:
                if not isinstance(decorator, ast.Call) or not isinstance(decorator.func, ast.Attribute):
                    continue
                if not isinstance(decorator.func.value, ast.Name) or decorator.func.value.id != "app":
                    continue
                if not decorator.args or not isinstance(decorator.args[0], ast.Constant):
                    continue
                method = decorator.func.attr.upper()
                route = decorator.args[0].value
                if isinstance(route, str) and route.startswith("/library"):
                    found.add((method, route))
                    self.assertTrue(
                        any(
                            isinstance(statement, ast.Expr)
                            and isinstance(statement.value, ast.Call)
                            and isinstance(statement.value.func, ast.Name)
                            and statement.value.func.id == "auth"
                            for statement in node.body
                        ),
                        f"{method} {route} must authenticate the worker token",
                    )
        self.assertTrue(expected.issubset(found), f"Missing routes: {expected - found}")


if __name__ == "__main__":
    unittest.main()
