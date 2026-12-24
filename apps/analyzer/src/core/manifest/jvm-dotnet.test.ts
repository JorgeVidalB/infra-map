import { describe, expect, it } from "vitest";
import { parseCsproj } from "./csproj.ts";
import { parseGradle } from "./gradle.ts";
import { parsePomXml } from "./maven.ts";

const entries = (m: { dependencies: Map<string, string | undefined> } | undefined) => [
  ...(m?.dependencies ?? []),
];

describe("pom.xml (tarea 6A.3c, ADR-045, C4)", () => {
  const POM = `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.3.1</version>
  </parent>
  <artifactId>orders</artifactId>
  <properties><java.version>21</java.version></properties>
  <dependencyManagement><dependencies><dependency>
    <groupId>x</groupId><artifactId>managed</artifactId>
  </dependency></dependencies></dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-web</artifactId>
    </dependency>
    <dependency>
      <groupId>org.postgresql</groupId><artifactId>postgresql</artifactId>
      <version>\${pg.version}</version><scope>runtime</scope>
    </dependency>
    <dependency>
      <groupId>org.junit.jupiter</groupId><artifactId>junit-jupiter</artifactId>
      <scope>test</scope>
    </dependency>
    <dependency>
      <groupId>jakarta.servlet</groupId><artifactId>jakarta.servlet-api</artifactId>
      <scope>provided</scope>
    </dependency>
  </dependencies>
</project>`;

  it("parent, dependencias de ejecución y versión de Java", () => {
    const pom = parsePomXml(POM);
    expect(pom?.isApp).toBe(true);
    expect(pom?.name).toBe("orders");
    expect(pom?.languageVersion).toBe("21");
    expect(entries(pom)).toEqual([
      ["org.springframework.boot:spring-boot-starter-parent", "3.3.1"],
      ["org.springframework.boot:spring-boot-starter-web", undefined],
      ["org.postgresql:postgresql", undefined],
    ]);
  });

  it("un agregador (packaging pom) no es una app; lo que no es un POM, undefined", () => {
    expect(parsePomXml("<project><packaging>pom</packaging></project>")?.isApp).toBe(false);
    expect(parsePomXml("<settings/>")).toBeUndefined();
    expect(parsePomXml("<project>")).toBeUndefined();
  });
});

describe("build.gradle(.kts) (tarea 6A.3c, ADR-045, C5)", () => {
  it("Kotlin DSL: plugins, coordenadas, platform y toolchain", () => {
    const gradle = parseGradle(`plugins {
  id("org.springframework.boot") version "3.3.1"
  kotlin("jvm") version "2.0.0"
}
java { toolchain { languageVersion.set(JavaLanguageVersion.of(21)) } }
dependencies {
  implementation(platform("org.springframework.boot:spring-boot-dependencies:3.3.1"))
  implementation("org.springframework.boot:spring-boot-starter-web")
  runtimeOnly("org.postgresql:postgresql:42.7.3") // driver
  implementation(libs.jackson)
  compileOnly("org.projectlombok:lombok:1.18.32")
  testImplementation("org.springframework.boot:spring-boot-starter-test")
  /* implementation("x:comentado:1.0.0") */
}`);
    expect(gradle.isApp).toBe(true);
    expect(gradle.languageVersion).toBe("21");
    expect(entries(gradle)).toEqual([
      ["org.springframework.boot:spring-boot", undefined],
      ["org.springframework.boot:spring-boot-dependencies", "3.3.1"],
      ["org.springframework.boot:spring-boot-starter-web", undefined],
      ["org.postgresql:postgresql", "42.7.3"],
    ]);
  });

  it("Groovy: forma de mapa, apply plugin y VERSION_1_8", () => {
    const gradle = parseGradle(`apply plugin: 'application'
sourceCompatibility = JavaVersion.VERSION_1_8
dependencies {
  implementation group: 'io.javalin', name: 'javalin', version: '6.1.3'
  api 'com.google.guava:guava:33.0.0-jre'
  annotationProcessor 'org.mapstruct:mapstruct-processor:1.5.5.Final'
}`);
    expect(gradle.isApp).toBe(true);
    expect(gradle.languageVersion).toBe("1.8");
    expect(entries(gradle)).toEqual([
      ["io.javalin:javalin", "6.1.3"],
      ["com.google.guava:guava", undefined],
    ]);
  });

  it("la raíz que solo configura no es una app", () => {
    expect(parseGradle("allprojects { repositories { mavenCentral() } }\n").isApp).toBe(false);
  });

  it("descarta coordenadas con variables y líneas enormes", () => {
    const gradle = parseGradle(
      `implementation("org.x:\${name}:1.0.0")\nimplementation("a:b:1.0.0"${" ".repeat(2000)})\n`,
    );
    expect(entries(gradle)).toEqual([]);
  });
});

describe(".csproj (tarea 6A.3c, ADR-045, C6)", () => {
  const WEB = `<Project Sdk="Microsoft.NET.Sdk.Web">
  <PropertyGroup>
    <TargetFramework>net8.0</TargetFramework>
    <AssemblyName>Orders.Api</AssemblyName>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Npgsql.EntityFrameworkCore.PostgreSQL" Version="8.0.4" />
    <PackageReference Include="Serilog.AspNetCore"><Version>[8.0,9.0)</Version></PackageReference>
    <PackageReference Include="../evil" Version="1.0.0" />
  </ItemGroup>
</Project>`;

  it("SDK Web: ASP.NET Core, paquetes y versión de .NET", () => {
    const proj = parseCsproj(WEB);
    expect(proj?.isApp).toBe(true);
    expect(proj?.name).toBe("Orders.Api");
    expect(proj?.languageVersion).toBe("8.0");
    expect(entries(proj)).toEqual([
      ["Microsoft.AspNetCore.App", undefined],
      ["Npgsql.EntityFrameworkCore.PostgreSQL", "8.0.4"],
      ["Serilog.AspNetCore", undefined],
    ]);
  });

  it("consola ejecutable sí; biblioteca y test no", () => {
    const exe = parseCsproj(
      '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFrameworks>net9.0;net48</TargetFrameworks></PropertyGroup></Project>',
    );
    expect(exe?.isApp).toBe(true);
    expect(exe?.languageVersion).toBe("9.0");
    expect(parseCsproj('<Project Sdk="Microsoft.NET.Sdk"/>')?.isApp).toBe(false);
    const test = parseCsproj(
      '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType></PropertyGroup><ItemGroup><PackageReference Include="Microsoft.NET.Test.Sdk" /></ItemGroup></Project>',
    );
    expect(test?.isApp).toBe(false);
  });

  it(".NET Framework y lo que no es un proyecto", () => {
    const old = parseCsproj(
      '<Project Sdk="Microsoft.NET.Sdk.Worker"><PropertyGroup><TargetFramework>net472</TargetFramework></PropertyGroup></Project>',
    );
    expect(old?.isApp).toBe(true);
    expect(old?.languageVersion).toBe("4.7.2");
    expect(parseCsproj("<Package/>")).toBeUndefined();
    expect(parseCsproj('<!DOCTYPE x><Project Sdk="Microsoft.NET.Sdk.Web"/>')).toBeUndefined();
  });
});
