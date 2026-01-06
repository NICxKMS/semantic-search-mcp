/**
 * Unit tests for Chunking Patterns
 * 
 * Tests the pre-compiled regex patterns for detecting code boundaries:
 * - CHUNKING_PATTERNS: Pattern map for all supported languages
 * - getChunkingPattern(): Get pattern by file extension
 * 
 * @module test/unit/text/patterns.test
 */

import { describe, it, expect } from "vitest";
import {
  CHUNKING_PATTERNS,
  getChunkingPattern,
} from "../../../src/text/patterns/chunking-patterns.js";

describe("Chunking Patterns", () => {
  // ========================================================================
  // CHUNKING_PATTERNS structure
  // ========================================================================

  describe("CHUNKING_PATTERNS", () => {
    it("should export patterns object", () => {
      expect(CHUNKING_PATTERNS).toBeDefined();
      expect(typeof CHUNKING_PATTERNS).toBe("object");
    });

    it("should have JavaScript/TypeScript patterns", () => {
      expect(CHUNKING_PATTERNS.js).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.jsx).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.ts).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.tsx).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.mjs).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.cjs).toBeInstanceOf(RegExp);
    });

    it("should have Python patterns", () => {
      expect(CHUNKING_PATTERNS.py).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.pyw).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.pyx).toBeInstanceOf(RegExp);
    });

    it("should have Java/Kotlin/Scala patterns", () => {
      expect(CHUNKING_PATTERNS.java).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.kt).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.kts).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.scala).toBeInstanceOf(RegExp);
    });

    it("should have C/C++ patterns", () => {
      expect(CHUNKING_PATTERNS.c).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.cpp).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.cc).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.cxx).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.h).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.hpp).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.hxx).toBeInstanceOf(RegExp);
    });

    it("should have C# patterns", () => {
      expect(CHUNKING_PATTERNS.cs).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.csx).toBeInstanceOf(RegExp);
    });

    it("should have Go pattern", () => {
      expect(CHUNKING_PATTERNS.go).toBeInstanceOf(RegExp);
    });

    it("should have Rust pattern", () => {
      expect(CHUNKING_PATTERNS.rs).toBeInstanceOf(RegExp);
    });

    it("should have PHP patterns", () => {
      expect(CHUNKING_PATTERNS.php).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.phtml).toBeInstanceOf(RegExp);
    });

    it("should have Ruby patterns", () => {
      expect(CHUNKING_PATTERNS.rb).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.rake).toBeInstanceOf(RegExp);
    });

    it("should have Swift pattern", () => {
      expect(CHUNKING_PATTERNS.swift).toBeInstanceOf(RegExp);
    });

    it("should have R patterns", () => {
      expect(CHUNKING_PATTERNS.r).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.R).toBeInstanceOf(RegExp);
    });

    it("should have Lua pattern", () => {
      expect(CHUNKING_PATTERNS.lua).toBeInstanceOf(RegExp);
    });

    it("should have shell script patterns", () => {
      expect(CHUNKING_PATTERNS.sh).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.bash).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.zsh).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.fish).toBeInstanceOf(RegExp);
    });

    it("should have CSS/style patterns", () => {
      expect(CHUNKING_PATTERNS.css).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.scss).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.sass).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.less).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.styl).toBeInstanceOf(RegExp);
    });

    it("should have markup/HTML patterns", () => {
      expect(CHUNKING_PATTERNS.html).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.htm).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.xml).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.svg).toBeInstanceOf(RegExp);
    });

    it("should have config file patterns", () => {
      expect(CHUNKING_PATTERNS.json).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.yaml).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.yml).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.toml).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.ini).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.env).toBeInstanceOf(RegExp);
    });

    it("should have documentation patterns", () => {
      expect(CHUNKING_PATTERNS.md).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.mdx).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.txt).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.rst).toBeInstanceOf(RegExp);
    });

    it("should have SQL pattern", () => {
      expect(CHUNKING_PATTERNS.sql).toBeInstanceOf(RegExp);
    });

    it("should have Perl patterns", () => {
      expect(CHUNKING_PATTERNS.pl).toBeInstanceOf(RegExp);
      expect(CHUNKING_PATTERNS.pm).toBeInstanceOf(RegExp);
    });

    it("should have Vim pattern", () => {
      expect(CHUNKING_PATTERNS.vim).toBeInstanceOf(RegExp);
    });
  });

  // ========================================================================
  // JavaScript/TypeScript Pattern Matching
  // ========================================================================

  describe("JavaScript/TypeScript patterns", () => {
    const pattern = CHUNKING_PATTERNS.js;

    it("should match function declarations", () => {
      expect(pattern.test("function myFunction")).toBe(true);
      expect(pattern.test("async function fetchData")).toBe(true);
      expect(pattern.test("export function publicFn")).toBe(true);
      expect(pattern.test("export async function asyncExport")).toBe(true);
    });

    it("should match class declarations", () => {
      expect(pattern.test("class MyClass")).toBe(true);
      expect(pattern.test("export class ExportedClass")).toBe(true);
    });

    it("should match variable declarations", () => {
      expect(pattern.test("const myConst")).toBe(true);
      expect(pattern.test("let myLet")).toBe(true);
      expect(pattern.test("var myVar")).toBe(true);
      expect(pattern.test("export const exported")).toBe(true);
    });

    it("should not match statements without proper identifiers", () => {
      expect(pattern.test("// function comment")).toBe(false);
      expect(pattern.test("return value")).toBe(false);
    });
  });

  describe("TypeScript-specific patterns", () => {
    const pattern = CHUNKING_PATTERNS.ts;

    it("should match interface declarations", () => {
      expect(pattern.test("interface MyInterface")).toBe(true);
      expect(pattern.test("export interface ExportedInterface")).toBe(true);
    });

    it("should match type aliases", () => {
      expect(pattern.test("type MyType")).toBe(true);
      expect(pattern.test("export type ExportedType")).toBe(true);
    });
  });

  // ========================================================================
  // Python Pattern Matching
  // ========================================================================

  describe("Python patterns", () => {
    const pattern = CHUNKING_PATTERNS.py;

    it("should match function definitions", () => {
      expect(pattern.test("def my_function")).toBe(true);
      expect(pattern.test("async def async_function")).toBe(true);
    });

    it("should match class definitions", () => {
      expect(pattern.test("class MyClass")).toBe(true);
    });

    it("should not match method calls or comments", () => {
      expect(pattern.test("# def comment")).toBe(false);
      expect(pattern.test("    def indented")).toBe(false);
    });
  });

  describe("Cython patterns", () => {
    const pattern = CHUNKING_PATTERNS.pyx;

    it("should match Cython-specific definitions", () => {
      expect(pattern.test("cdef my_c_function")).toBe(true);
      expect(pattern.test("cpdef hybrid_function")).toBe(true);
      expect(pattern.test("def python_function")).toBe(true);
      expect(pattern.test("class MyClass")).toBe(true);
    });
  });

  // ========================================================================
  // Java Pattern Matching
  // ========================================================================

  describe("Java patterns", () => {
    const pattern = CHUNKING_PATTERNS.java;

    it("should match class declarations", () => {
      expect(pattern.test("public class MyClass")).toBe(true);
      expect(pattern.test("private class PrivateClass")).toBe(true);
      expect(pattern.test("class DefaultClass")).toBe(true);
    });

    it("should match interface declarations", () => {
      expect(pattern.test("public interface MyInterface")).toBe(true);
      expect(pattern.test("interface DefaultInterface")).toBe(true);
    });

    it("should match method declarations", () => {
      expect(pattern.test("public void myMethod")).toBe(true);
      expect(pattern.test("private static int count")).toBe(true);
      expect(pattern.test("protected String getName")).toBe(true);
    });

    it("should match enum declarations", () => {
      expect(pattern.test("public enum MyEnum")).toBe(true);
    });
  });

  // ========================================================================
  // Go Pattern Matching
  // ========================================================================

  describe("Go patterns", () => {
    const pattern = CHUNKING_PATTERNS.go;

    it("should match function declarations", () => {
      expect(pattern.test("func myFunction")).toBe(true);
    });

    it("should match type declarations", () => {
      expect(pattern.test("type MyStruct")).toBe(true);
    });

    it("should match const and var declarations", () => {
      expect(pattern.test("const myConst")).toBe(true);
      expect(pattern.test("var myVar")).toBe(true);
    });
  });

  // ========================================================================
  // Rust Pattern Matching
  // ========================================================================

  describe("Rust patterns", () => {
    const pattern = CHUNKING_PATTERNS.rs;

    it("should match function declarations", () => {
      expect(pattern.test("fn my_function")).toBe(true);
      expect(pattern.test("pub fn public_function")).toBe(true);
    });

    it("should match struct/enum/trait declarations", () => {
      expect(pattern.test("struct MyStruct")).toBe(true);
      expect(pattern.test("pub struct PublicStruct")).toBe(true);
      expect(pattern.test("enum MyEnum")).toBe(true);
      expect(pattern.test("trait MyTrait")).toBe(true);
    });

    it("should match impl blocks", () => {
      expect(pattern.test("impl MyStruct")).toBe(true);
      expect(pattern.test("pub impl PublicImpl")).toBe(true);
    });

    it("should match const/static/mod declarations", () => {
      expect(pattern.test("const MY_CONST")).toBe(true);
      expect(pattern.test("static MY_STATIC")).toBe(true);
      expect(pattern.test("mod my_module")).toBe(true);
    });
  });

  // ========================================================================
  // CSS Pattern Matching
  // ========================================================================

  describe("CSS patterns", () => {
    const pattern = CHUNKING_PATTERNS.css;

    // The CSS pattern /^(\.|#|@media|@keyframes|@font-face|\w+)\s*[{,]/
    // requires: start with (. | # | @media | @keyframes | @font-face | word), optional space, then { or ,

    it("should match element selectors with brace", () => {
      expect(pattern.test("body {")).toBe(true);
      expect(pattern.test("div {")).toBe(true);
      expect(pattern.test("div{")).toBe(true);
    });

    it("should match media queries", () => {
      expect(pattern.test("@media {")).toBe(true);
    });

    it("should match keyframes", () => {
      expect(pattern.test("@keyframes {")).toBe(true);
    });

    it("should match font-face", () => {
      expect(pattern.test("@font-face {")).toBe(true);
    });

    it("should match selectors with comma (selector list)", () => {
      expect(pattern.test("div,")).toBe(true);
      expect(pattern.test("body,")).toBe(true);
    });
  });

  // ========================================================================
  // Markdown Pattern Matching
  // ========================================================================

  describe("Markdown patterns", () => {
    const pattern = CHUNKING_PATTERNS.md;

    it("should match headings", () => {
      expect(pattern.test("# Heading 1")).toBe(true);
      expect(pattern.test("## Heading 2")).toBe(true);
      expect(pattern.test("### Heading 3")).toBe(true);
      expect(pattern.test("###### Heading 6")).toBe(true);
    });

    it("should match code blocks", () => {
      expect(pattern.test("```javascript")).toBe(true);
      expect(pattern.test("```")).toBe(true);
    });

    it("should match horizontal rules", () => {
      expect(pattern.test("***")).toBe(true);
      expect(pattern.test("___")).toBe(true);
    });
  });

  // ========================================================================
  // SQL Pattern Matching
  // ========================================================================

  describe("SQL patterns", () => {
    const pattern = CHUNKING_PATTERNS.sql;

    it("should match DDL statements", () => {
      expect(pattern.test("CREATE TABLE")).toBe(true);
      expect(pattern.test("ALTER TABLE")).toBe(true);
      expect(pattern.test("DROP TABLE")).toBe(true);
    });

    it("should match DML statements", () => {
      expect(pattern.test("INSERT INTO")).toBe(true);
      expect(pattern.test("UPDATE users")).toBe(true);
      expect(pattern.test("DELETE FROM")).toBe(true);
      expect(pattern.test("SELECT *")).toBe(true);
    });

    it("should match other SQL statements", () => {
      expect(pattern.test("WITH cte")).toBe(true);
      expect(pattern.test("DECLARE @var")).toBe(true);
      expect(pattern.test("BEGIN transaction")).toBe(true);
    });

    it("should be case-insensitive", () => {
      expect(pattern.test("create table")).toBe(true);
      expect(pattern.test("Create Table")).toBe(true);
    });
  });

  // ========================================================================
  // Config File Pattern Matching
  // ========================================================================

  describe("JSON patterns", () => {
    const pattern = CHUNKING_PATTERNS.json;

    it("should match object/array property definitions", () => {
      expect(pattern.test('  "dependencies": {')).toBe(true);
      expect(pattern.test('  "scripts": [')).toBe(true);
    });
  });

  describe("YAML patterns", () => {
    const pattern = CHUNKING_PATTERNS.yaml;

    it("should match top-level keys", () => {
      expect(pattern.test("services:")).toBe(true);
      expect(pattern.test("version: ")).toBe(true);
    });

    it("should match multiline values", () => {
      expect(pattern.test("description: |")).toBe(true);
      expect(pattern.test("content: >")).toBe(true);
    });
  });

  describe("ENV patterns", () => {
    const pattern = CHUNKING_PATTERNS.env;

    it("should match environment variables", () => {
      expect(pattern.test("DATABASE_URL=")).toBe(true);
      expect(pattern.test("API_KEY=")).toBe(true);
      expect(pattern.test("NODE_ENV=")).toBe(true);
    });

    it("should not match lowercase or invalid names", () => {
      expect(pattern.test("database_url=")).toBe(false);
      expect(pattern.test("123_VAR=")).toBe(false);
    });
  });

  // ========================================================================
  // getChunkingPattern function
  // ========================================================================

  describe("getChunkingPattern", () => {
    it("should return pattern for known extension", () => {
      expect(getChunkingPattern("js")).toBe(CHUNKING_PATTERNS.js);
      expect(getChunkingPattern("py")).toBe(CHUNKING_PATTERNS.py);
      expect(getChunkingPattern("ts")).toBe(CHUNKING_PATTERNS.ts);
      expect(getChunkingPattern("go")).toBe(CHUNKING_PATTERNS.go);
      expect(getChunkingPattern("rs")).toBe(CHUNKING_PATTERNS.rs);
    });

    it("should return JS pattern as default for unknown extension", () => {
      expect(getChunkingPattern("xyz")).toBe(CHUNKING_PATTERNS.js);
      expect(getChunkingPattern("unknown")).toBe(CHUNKING_PATTERNS.js);
      expect(getChunkingPattern("")).toBe(CHUNKING_PATTERNS.js);
    });

    it("should handle various extensions", () => {
      expect(getChunkingPattern("java")).toBe(CHUNKING_PATTERNS.java);
      expect(getChunkingPattern("cpp")).toBe(CHUNKING_PATTERNS.cpp);
      expect(getChunkingPattern("css")).toBe(CHUNKING_PATTERNS.css);
      expect(getChunkingPattern("md")).toBe(CHUNKING_PATTERNS.md);
      expect(getChunkingPattern("sql")).toBe(CHUNKING_PATTERNS.sql);
    });
  });
});
