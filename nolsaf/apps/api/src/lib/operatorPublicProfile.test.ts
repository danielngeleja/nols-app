import { describe, expect, it } from "vitest";
import { travellerOperatorProfile, withoutDocumentPhotos } from "./operatorPublicProfile.js";
import { photoLimitBreaches } from "./operatorPhotoLimits.js";

const C = "https://res.cloudinary.com/demo/image/upload/v1";
const ID = `${C}/agent-documents/national_id_or_passport/a.pdf`;
const RECEIPT = `${C}/agent-operator/proof/receipt.jpg`;
const LION = `${C}/agent-operator/attractions/lion.jpg`;
const OLD_PROOF = "https://files.example/uploads/old-permit.png";

const approved = {
  companyName: "Test Safaris", description: "Trips", businessAddress: "Arusha", yearsInOperation: 4,
  tinNumber: "SECRET-TIN", businessRegistrationNumber: "SECRET-REG", businessLicenseNumber: "SECRET-LIC", tourismPermitNumber: "SECRET-PERMIT", vehiclePermitNumber: "SECRET-VP",
  contactPersonName: "SECRET-NAME", contactPersonPhone: "SECRET-P1", contactPersonEmail: "SECRET-E1", contactPersonNationality: "SECRET-N", contactPhone: "SECRET-P2", contactEmail: "SECRET-E2",
  companyPhone: "SECRET-P3", companyEmail: "SECRET-E3", whatsapp: "SECRET-W", companyWebsite: "SECRET-SITE", blockedPeriods: "SECRET-B", capacityNotes: "SECRET-C",
  approvedSnapshot: { tinNumber: "SECRET-TIN" }, removedPackages: [{ item: { name: "SECRET-R" } }], documentProofs: { nationalId: { url: ID } }, somethingNew: "SECRET-NEW",
  companyLogoUrl: `${C}/agent-operator/logo/l.jpg`,
  gallery: [LION, RECEIPT, ID, OLD_PROOF],
  classifiedPhotos: { attractions: [LION, ID], proof: [RECEIPT, ID, OLD_PROOF], office: [] },
  vehicles: [{ id: "v1", type: "Land Cruiser", quantity: "2", registrationNumber: "SECRET-PLATE", notes: "SECRET-NOTE" }],
  packageItems: [{ id: "p1", name: "Serengeti", pricePerPerson: "500", currency: "USD", images: [LION, RECEIPT], coverImage: ID, internalNote: "SECRET-I" }],
};

describe("what travellers see of an operator", () => {
  it("keeps documents, numbers, contacts, plates and unknown fields private", () => {
    const text = JSON.stringify(travellerOperatorProfile(approved));
    expect(text).not.toMatch(/SECRET|agent-documents|proof|old-permit|approvedSnapshot|documentProofs/);
  });

  it("keeps what sells the trip", () => {
    expect(travellerOperatorProfile(approved)).toMatchObject({
      companyName: "Test Safaris", physicalLocation: "Arusha", yearsInOperation: 4,
      gallery: [LION], classifiedPhotos: { attractions: [LION], office: [] },
      vehicles: [{ id: "v1", type: "Land Cruiser", quantity: "2" }],
      packageItems: [{ id: "p1", name: "Serengeti", pricePerPerson: "500", images: [LION] }],
    });
  });

  it("hides a photo that only the working copy marks as proof", () => {
    const shown = travellerOperatorProfile({ gallery: [OLD_PROOF, LION] }, { classifiedPhotos: { proof: [OLD_PROOF] } });
    expect(shown.gallery).toEqual([LION]);
  });

  it("copes with an empty or broken profile", () => {
    expect(travellerOperatorProfile({ gallery: "x", classifiedPhotos: null, packageItems: "x" })).toMatchObject({ gallery: [], packageItems: [], vehicles: [] });
  });
});

describe("documents are never photos", () => {
  it("takes documents out of the groups and proof out of the gallery, keeping the rest", () => {
    const tidy = withoutDocumentPhotos(approved);
    expect(tidy.classifiedPhotos).toEqual({ attractions: [LION], proof: [RECEIPT, OLD_PROOF], office: [] });
    expect(tidy.gallery).toEqual([LION]);
    expect(tidy.tinNumber).toBe("SECRET-TIN");
    expect(withoutDocumentPhotos(tidy)).toEqual(tidy);
  });

  it("does not count old attached documents against the photo limit", () => {
    const old = { classifiedPhotos: { proof: [ID, `${ID}?2`, `${ID}?3`, RECEIPT] } };
    expect(photoLimitBreaches(withoutDocumentPhotos(old).classifiedPhotos, {})).toEqual([]);
  });

  it("passes through a missing profile", () => {
    expect(withoutDocumentPhotos(null)).toBeNull();
    expect(withoutDocumentPhotos({ companyName: "A" })).toEqual({ companyName: "A" });
  });
});
