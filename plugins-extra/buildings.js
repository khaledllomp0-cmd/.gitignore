if (require('node:worker_threads').isMainThread)
    return module.exports = { hidden: true }

const buildings = require("../items/buildings.json")
const { waitForResult, sendXT, botConfig } = require("../ggeBot")
const { resources } = require("../protocols")
const { MinuteSkipType, spendSkip } = require("../plugins/skips")

function costTable(castle) {
    return [
        [!botConfig.externalEvent ? "costWood" : "tempServerCostWood", "wood", castle],
        [!botConfig.externalEvent ? "costStone" : "tempServerCostStone", "stone", castle],
        ["costAquamarine", "aqua", castle],
        ["costGlass", "glass", castle],
        ["costIron", "iron", castle],
        ["costOil", "oil", castle],
        ["costCoal", "coal", castle],
        ["costLegendaryToken", "legendaryToken", resources],
        ["costLegendaryMaterial", "legendaryMaterial", resources],
        ["costPlaster", "plaster", resources],
        ["costDragonScaleTile", "dragonScaleTile", resources],
        ["costC2", "rubies", resources],
        ["costC1", "coins", resources],
        ["costImperialDucat", "imperialDucat", resources],
        ["costGoldToken", "goldToken", resources],
        ["costFloraToken", "floraToken", resources],
        ["costCommonStraw", "CommonStraw", resources],
        ["costSceatToken", "SceatToken", resources],
        ["costRareNails", "RareNails", resources],
        ["costRareGlue", "RareGlue", resources]
    ]
}
function getBuildingsByGroup(castle, wodID) {
    const list = []
    
    for (let start = wodID; true;) {
        let item = buildings.find(building => building.wodID == start)
        if (!item.upgradeWodID)
            break
    
        list.push(item.wodID)
    
        if (start == item.upgradeWodID)
            throw new Error("RECURSION")
    
        start = item.upgradeWodID
    }

    return castle.buildings.reduce((accumulator, object) => {
        let building = buildings.find(e => e?.wodID == list.find(wodID => wodID == object.wodID))
        if (building)
            accumulator.push({ building, ownerID: object.ownerID })
        return accumulator
    }, [])
}
/**
 * @param {Number} ownerID 
 */
async function skipBuilding(castle, ownerID) {
    const building = castle.buildings.find(e => e.ownerID == ownerID)
    if (!building)
        throw new Error("BUILDING_NOT_FOUND")

    let buildingInfo = buildings.find(e => e?.wodID == buildings.find(e => e?.wodID == building.wodID).upgradeWodID)
    if (buildingInfo == undefined)
        throw new Error("BUILDING_INFO_NOT_FOUND")

    let timeToSkip = Number(buildingInfo.buildDuration) / building.constructionBoost - building.buildTime
    let fastSkip = false
    do {
        if (fastSkip) {
            await sendXT("fco", JSON.stringify({ OID: ownerID, FS: 1 }))
            await waitForResult("fco", 1000 * 10, (obj, r) => {
                return r != 0 || obj?.O[1] == ownerID
            })
            break
        }

        const skip = spendSkip(timeToSkip - 4 * 60)
        if (!skip)
            throw new Error("FAILED_TO_SKIP")

        await sendXT("msb", JSON.stringify({ OID: ownerID, MST: skip }))
        await waitForResult("msb", (obj, result) => {
            if (result != 0)
                return true

            if (obj.scl.OIDL.find(e => e == ownerID))
                return true

            return false
        })
        timeToSkip -= MinuteSkipType[skip] * 60
    } while (timeToSkip > 0)
}
/**
 * @param {Number} ownerID 
 */
async function upgradeBuilding(castle, ownerID) {
    if (castle.buildingSlots.find(e => e == -1) == undefined)
        throw new Error("NO_FREE_BUILDING_SLOTS")

    let currentBuilding = castle.buildings?.find(e => e.ownerID == ownerID)
    if (currentBuilding == undefined)
        throw new Error("BUILDING_NOT_FOUND")

    let buildingInfo = buildings.find(e => e?.wodID == currentBuilding.wodID)
    if (buildingInfo == undefined)
        throw new Error("BUILDING_INFO_NOT_FOUND")

    if (!buildingInfo.upgradeWodID)
        throw new Error("BUILDING_FULLY_UPGRADED")

    let newBuildingInfo = buildings.find(e => e?.wodID == buildingInfo.upgradeWodID)

    if (!costTable(castle).every(([costObject, resourceKey, resources]) =>
        (Number(newBuildingInfo[costObject] ?? 0)) <= (resources[resourceKey] ?? 0)))
        throw new Error("NOT_ENOUGH_RESOURCE")

    await sendXT("eup", JSON.stringify({ OID: ownerID, PWR: 0, PO: -1 }))
    let [obj] = await waitForResult("eup", 1000 * 10, obj => {
        return obj?.O?.find(e => e[1] == ownerID)
    })

    let timeToSkip = Number(newBuildingInfo.buildDuration) / castle.getProductionData.buildSpeedBoost - obj.O[0][5]

    do {
        if (timeToSkip <= 4 * 60) {
            await sendXT("fco", JSON.stringify({ OID: ownerID, FS: 1 }))
            await waitForResult("fco", 1000 * 10, (obj, r) => {
                return r != 0 || obj?.O[1] == ownerID
            })
            break
        }

        const skip = spendSkip(timeToSkip - 4 * 60)
        if (!skip)
            throw new Error("FAILED_TO_SKIP")

        await sendXT("msb", JSON.stringify({ OID: ownerID, MST: skip }))
        await waitForResult("msb", (obj, result) => {
            if(result != 0)
                return true

            if(obj.scl.OIDL.find(e => e == ownerID))
                return true

            return false
        })
        timeToSkip -= MinuteSkipType[skip] * 60
    } while (timeToSkip > 0)
    
    costTable(castle).forEach(([costObject, resourceKey, resources]) => 
        resources[resourceKey] -= (newBuildingInfo[costObject] ?? 0))

    return waitForResult("ego", 1000 * 10, obj => {
        return obj?.O[1] == ownerID
    })
}

module.exports = { upgradeBuilding, skipBuilding, costTable, getBuildingsByGroup }