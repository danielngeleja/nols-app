import { describe, expect, it } from "vitest";
import { MAX_FILE_BYTES, TEMPLATE_CSV, parsePassengers, readListFile } from "./passengerList";

const file = (name: string, body: BlobPart) => new File([body], name);

describe("a list of people", () => {
  it("reads the template's columns, in any order, and leaves its example out", () => {
    expect(parsePassengers(`${TEMPLATE_CSV}Asha,Mushi,0712 345 678,31,f,Kenyan`).people).toEqual([{ firstname: "Asha", lastname: "Mushi", phone: "0712345678", age: "31", gender: "Female", nationality: "Kenyan" }]);
    expect(parsePassengers('Surname;Age;First Name\n"Lema; Jr";20;Juma').people).toEqual([{ firstname: "Juma", lastname: "Lema; Jr", age: "20" }]);
  });
  it("reads cells pasted from Excel, with or without headings", () => {
    expect(parsePassengers("Name\tPhone\nAsha Ali Mushi\t+255712345678").people).toEqual([{ firstname: "Asha", lastname: "Ali Mushi", phone: "+255712345678" }]);
    expect(parsePassengers("1. Asha Mushi\nJuma").people).toEqual([{ firstname: "Asha", lastname: "Mushi" }, { firstname: "Juma", lastname: "-" }]);
    expect(parsePassengers("Asha\tMushi\nJuma\tLema").people.map((p) => p.lastname)).toEqual(["Mushi", "Lema"]);
  });
  it("turns formulas, tags and hidden marks into plain names", () => {
    const { people } = parsePassengers('First name,Last name,Nationality\n"=HYPERLINK(""http://bad.test"",""Win"")",@SUM(1),<img src=x onerror=alert(1)>\n+cmd|\' /C calc\'!A0,-2+3,\u202eevil');
    for (const value of people.flatMap((p) => Object.values(p))) expect(value).not.toMatch(/^[=+\-@]|[<>\u202e]/);
  });
  it("keeps only its own columns", () => {
    const { people } = parsePassengers("First name,Last name,__proto__,constructor,isAdmin\nAsha,Mushi,x,y,true");
    expect(Object.keys(people[0])).toEqual(["firstname", "lastname"]);
    expect(({} as any).isAdmin).toBeUndefined();
  });
  it("drops numbers Excel has broken, and says how many", () => {
    const list = parsePassengers("First name,Last name,Phone,Age\nAsha,Mushi,2.55712E+11,999\n,,0712345678,3");
    expect(list).toMatchObject({ people: [{ firstname: "Asha", lastname: "Mushi" }], badPhones: 1, skipped: 1 });
  });
  it("stops at 1,000 people, quickly", () => {
    const list = parsePassengers(`Name\n${"Asha Mushi\n".repeat(40000)}`);
    expect(list.people).toHaveLength(1000);
    expect(list.tooMany).toBe(true);
  });
});

describe("the file itself", () => {
  it("refuses workbooks, even renamed, and says what to do", async () => {
    await expect(readListFile(file("list.xlsx", "x"))).rejects.toThrow(/copy them, then paste/);
    await expect(readListFile(file("list.csv", new Uint8Array([0x50, 0x4b, 3, 4])))).rejects.toThrow(/Excel workbook/);
    await expect(readListFile(file("list.csv", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])))).rejects.toThrow(/Excel workbook/);
  });
  it("refuses programs, other kinds, empty and very large files", async () => {
    await expect(readListFile(file("list.csv", new Uint8Array([0x4d, 0x5a, 0, 1])))).rejects.toThrow(/only read a CSV/);
    await expect(readListFile(file("list.html", "<script>"))).rejects.toThrow(/only read a CSV/);
    await expect(readListFile(file("list.csv", ""))).rejects.toThrow(/empty/);
    await expect(readListFile(file("list.csv", "a".repeat(MAX_FILE_BYTES + 1)))).rejects.toThrow(/too large/);
  });
  it("reads names saved by older Excel", async () => {
    expect(await readListFile(file("list.csv", new Uint8Array([0x4a, 0x6f, 0x73, 0xe9])))).toBe("José");
  });
});
