import Camera from './Camera.js'
import Chunks from './Chunks.js'
import Grass from './Grass.js'
import Noises from './Noises.js'
import Player from './Player.js'
import Renderer from './Renderer.js'
import Sky from './Sky.js'
import Terrains from './Terrains.js'
import Water from './Water.js'
import Weather from './Weather.js'
import Wildlife from './Wildlife.js'
import Wanderers from './Wanderers.js'
import Collectibles from './Collectibles.js'
import Camp from './Camp.js'
import FavourMarkers from './FavourMarkers.js'
import Festival from './Festival.js'
import Lookouts from './Lookouts.js'
import Cave from './Cave.js'
import Restoration from './Restoration.js'
import Scenery from './Scenery.js'
import CampJobs from './CampJobs.js'
import Voices from './Voices.js'
import Corners from './Corners.js'
import Builds from './Builds.js'
import Trails from './Trails.js'
import Bigfoot from './Bigfoot.js'
import KarateCow from './KarateCow.js'
import Dojo from './Dojo.js'
import Hideout from './Hideout.js'
import Kage from './Kage.js'
import Ducks from './Ducks.js'
import Blobs from './Blobs.js'
import FoxFriend from './FoxFriend.js'

import * as THREE from 'three'

export default class View
{
    static instance

    static getInstance()
    {
        return View.instance
    }

    constructor()
    {
        if(View.instance)
            return View.instance

        View.instance = this

        this.scene = new THREE.Scene()
        
        this.camera = new Camera()
        this.renderer = new Renderer()
        this.noises = new Noises()
        this.sky = new Sky()
        this.water = new Water()
        this.terrains = new Terrains()
        this.chunks = new Chunks()
        this.player = new Player()
        this.grass = new Grass()
        this.weather = new Weather()
        this.wildlife = new Wildlife()
        this.wanderers = new Wanderers()
        this.collectibles = new Collectibles()
        this.camp = new Camp()
        this.favourMarkers = new FavourMarkers()
        this.festival = new Festival()
        this.lookouts = new Lookouts()
        this.cave = new Cave()
        this.restoration = new Restoration()
        this.scenery = new Scenery()
        this.campJobs = new CampJobs()
        this.voices = new Voices()
        this.corners = new Corners()
        this.builds = new Builds()
        this.trails = new Trails()
        this.bigfoot = new Bigfoot()
        this.ducks = new Ducks()
        this.blobs = new Blobs()
        this.karateCow = new KarateCow()
        this.dojo = new Dojo()
        this.hideout = new Hideout()
        this.kage = new Kage()
        this.foxFriend = new FoxFriend()
    }

    resize()
    {
        this.camera.resize()
        this.renderer.resize()
        this.sky.resize()
        this.terrains.resize()
    }

    update()
    {
        this.sky.update()
        this.water.update()
        this.terrains.update()
        this.chunks.update()
        this.player.update()
        this.grass.update()
        this.weather.update()
        this.wildlife.update()
        this.wanderers.update()
        this.collectibles.update()
        this.camp.update()
        this.favourMarkers.update()
        this.festival.update()
        this.lookouts.update()
        this.cave.update()
        this.restoration.update()
        this.scenery.update()
        this.campJobs.update()
        this.voices.update()
        this.corners.update()
        this.builds.update()
        this.trails.update()
        this.bigfoot.update()
        this.ducks.update()
        this.blobs.update()
        this.karateCow.update()
        this.dojo.update()
        this.hideout.update()
        this.kage.update()
        this.foxFriend.update()
        this.camera.update()
        this.renderer.update()
    }

    destroy()
    {
    }
}