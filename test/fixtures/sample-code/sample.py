# Sample Python file for testing
def greet(name: str) -> str:
    """Greet a person by name."""
    return f"Hello, {name}!"

class Person:
    def __init__(self, name: str, age: int):
        self.name = name
        self.age = age
    
    def birthday(self):
        self.age += 1
        return self.age
